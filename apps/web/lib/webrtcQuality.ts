"use client";

import { useEffect, useRef, useState } from "react";
import { AudioPresets, Track, VideoPresets, type Room, type RoomOptions } from "livekit-client";
import { clearCallSignal, pushCallSignal, type NetMode } from "./network";

export type CallQuality =
  | "excellent"
  | "good"
  | "fair"
  | "poor"
  | "bad"
  | "reconnecting";

export interface QualitySample {
  quality: CallQuality;
  rttMs: number | null;
  lossPct: number | null;
  jitterMs: number | null;
  sendKbps: number | null;
  recvKbps: number | null;
  availableSendKbps: number | null;
}

const SAMPLE_MS = 3000;

interface Engines {
  publisher?: {
    getStats?: () => Promise<RTCStatsReport> | undefined;
    getSenders?: () => RTCRtpSender[];
  };
  subscriber?: { getStats?: () => Promise<RTCStatsReport> | undefined };
}

function enginesOf(room: Room): Engines | undefined {
  return (room.engine as unknown as { pcManager?: Engines }).pcManager;
}

function nominatedRtt(report: RTCStatsReport): number | null {
  let rtt: number | null = null;
  report.forEach((s) => {
    const st = s as RTCIceCandidatePairStats & { nominated?: boolean; state?: string };
    if (st.type === "candidate-pair" && st.nominated && st.state === "succeeded") {
      const v = typeof st.currentRoundTripTime === "number" ? st.currentRoundTripTime * 1000 : null;
      if (v != null && (rtt == null || v < rtt)) rtt = v;
    }
  });
  return rtt;
}

const isMedia = (st: Record<string, unknown>) =>
  st.kind === "audio" || st.kind === "video" || st.mediaType === "audio" || st.mediaType === "video";

/**
 * Samples the publisher + subscriber RTCPeerConnections every SAMPLE_MS and
 * derives a coarse call quality from real WebRTC stats (RTT, packet loss,
 * jitter, throughput). Also feeds the app-level network store so non-call UI
 * can adapt to a struggling connection.
 */
export function useCallQuality(roomRef: React.RefObject<Room | null>, active: boolean): QualitySample {
  const [sample, setSample] = useState<QualitySample>({
    quality: "good",
    rttMs: null,
    lossPct: null,
    jitterMs: null,
    sendKbps: null,
    recvKbps: null,
    availableSendKbps: null,
  });
  const prevCounters = useRef(new Map<string, { recv: number; lost: number; sent: number; received: number }>());

  useEffect(() => {
    if (!active) {
      clearCallSignal();
      return;
    }
    clearCallSignal();
    const prev = prevCounters.current;
    prev.clear();
    let cancelled = false;
    let lastT = Date.now();

    const tick = async () => {
      const room = roomRef.current;
      const engines = room ? enginesOf(room) : undefined;
      if (!engines || cancelled) return;
      try {
        const [pub, sub] = await Promise.all([
          engines.publisher?.getStats?.() ?? Promise.resolve(undefined),
          engines.subscriber?.getStats?.() ?? Promise.resolve(undefined),
        ]);
        if (cancelled) return;

        const now = Date.now();
        const dt = Math.max(0.5, (now - lastT) / 1000);
        lastT = now;

        const rtts = [pub, sub].map((r) => (r ? nominatedRtt(r) : null)).filter((v): v is number => v != null);
        const rttMs = rtts.length ? Math.min(...rtts) : null;

        let lostDelta = 0;
        let mediaDelta = 0;
        let jitterMs: number | null = null;
        let bytesSentDelta = 0;
        let bytesRecvDelta = 0;
        const availableRates: number[] = [];

        for (const report of [pub, sub]) {
          if (!report) continue;
          report.forEach((s) => {
            const st = s as Record<string, unknown>;
            if (st.type === "candidate-pair" && st.nominated === true && st.state === "succeeded"
              && typeof st.availableOutgoingBitrate === "number"
              && st.availableOutgoingBitrate > 0) {
              availableRates.push(st.availableOutgoingBitrate / 1000);
            }
            if (st.type === "inbound-rtp" && isMedia(st)) {
              const key = `in:${s.id}`;
              const p = prev.get(key) ?? { recv: 0, lost: 0, sent: 0, received: 0 };
              const recv = Number(st.packetsReceived ?? 0);
              const lost = Number(st.packetsLost ?? 0);
              lostDelta += Math.max(0, lost - p.lost);
              mediaDelta += Math.max(0, recv - p.recv) + Math.max(0, lost - p.lost);
              prev.set(key, { ...p, recv, lost });
              if (typeof st.jitter === "number" && Number(st.packetsReceived ?? 0) > 0) {
                const j = st.jitter * 1000;
                if (jitterMs == null || j > jitterMs) jitterMs = j;
              }
            } else if (st.type === "outbound-rtp" && isMedia(st)) {
              const key = `out:${s.id}`;
              const p = prev.get(key) ?? { recv: 0, lost: 0, sent: 0, received: 0 };
              const sent = Number(st.bytesSent ?? 0);
              bytesSentDelta += Math.max(0, sent - p.sent);
              prev.set(key, { ...p, sent });
            }
          });
          // bytesReceived for inbound streams lives on inbound-rtp too
          report.forEach((s) => {
            const st = s as Record<string, unknown>;
            if (st.type === "inbound-rtp" && isMedia(st)) {
              const key = `inb:${s.id}`;
              const p = prev.get(key) ?? { recv: 0, lost: 0, sent: 0, received: 0 };
              const received = Number(st.bytesReceived ?? 0);
              bytesRecvDelta += Math.max(0, received - p.received);
              prev.set(key, { ...p, received });
            }
          });
        }

        const intervalLoss = mediaDelta > 0 ? (lostDelta / mediaDelta) * 100 : null;
        const sendKbps = (bytesSentDelta * 8) / 1000 / dt;
        const recvKbps = (bytesRecvDelta * 8) / 1000 / dt;
        const availableSendKbps = availableRates.length ? Math.min(...availableRates) : null;

        let quality: CallQuality;
        if (rttMs == null && intervalLoss == null && jitterMs == null && availableSendKbps == null) {
          quality = "good"; // stats not populated yet — assume ok
        } else if ((availableSendKbps != null && availableSendKbps < 180)
          || (rttMs ?? 0) > 700 || (intervalLoss ?? 0) > 15) {
          quality = "bad";
        } else if ((availableSendKbps != null && availableSendKbps < 350)
          || (rttMs ?? 0) > 400 || (intervalLoss ?? 0) > 8 || (jitterMs ?? 0) > 60) {
          quality = "poor";
        } else if ((availableSendKbps != null && availableSendKbps < 650)
          || (rttMs ?? 0) > 200 || (intervalLoss ?? 0) > 3 || (jitterMs ?? 0) > 30) {
          quality = "fair";
        } else if ((rttMs ?? 0) > 100 || (intervalLoss ?? 0) > 1) {
          quality = "good";
        } else {
          quality = "excellent";
        }

        setSample({ quality, rttMs, lossPct: intervalLoss, jitterMs, sendKbps, recvKbps, availableSendKbps });

        const net: NetMode =
          quality === "bad" || quality === "poor" ? "extreme" : quality === "fair" ? "limited" : "good";
        if (rttMs != null || intervalLoss != null || jitterMs != null || availableSendKbps != null) {
          pushCallSignal(net);
        }
      } catch {
        /* getStats unsupported or PC closed */
      }
    };

    const timer = setInterval(() => void tick(), SAMPLE_MS);
    void tick();
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearCallSignal();
    };
  }, [active, roomRef]);

  return sample;
}

/** Capture profiles ordered high → minimal. */
export const CAPTURE_PROFILES = {
  high: { resolution: { width: 1280, height: 720, frameRate: 30 }, maxBitrate: 1_400_000 },
  medium: { resolution: { width: 640, height: 480, frameRate: 24 }, maxBitrate: 700_000 },
  low: { resolution: { width: 320, height: 240, frameRate: 15 }, maxBitrate: 300_000 },
  minimal: { resolution: { width: 256, height: 144, frameRate: 12 }, maxBitrate: 110_000 },
} as const;

export type CaptureProfileName = keyof typeof CAPTURE_PROFILES;

export function profileForQuality(q: CallQuality): CaptureProfileName {
  switch (q) {
    case "excellent":
    case "good":
      return "high";
    case "fair":
      return "medium";
    case "poor":
      return "low";
    case "bad":
    case "reconnecting":
      return "minimal";
  }
}

const PROFILE_ORDER: CaptureProfileName[] = ["high", "medium", "low", "minimal"];
void PROFILE_ORDER;

/** Baseline capture profile implied by the coarse network mode. */
export function profileForNetMode(mode: NetMode): CaptureProfileName {
  switch (mode) {
    case "extreme":
      return "minimal";
    case "limited":
      return "medium";
    default:
      return "high";
  }
}

/**
 * Room options tuned per network mode. Audio always uses the speech preset
 * (Opus, low bitrate, DTX + RED enabled by default for mono) — voice quality
 * is prioritised over video on weak links. Simulcast + dynacast let the
 * subscriber pick the cheapest layer and pause layers nobody watches.
 */
export function roomOptionsForNetMode(mode: NetMode): RoomOptions {
  const base: RoomOptions = {
    adaptiveStream: { pixelDensity: "screen" },
    dynacast: true,
    publishDefaults: {
      audioPreset: AudioPresets.speech,
      dtx: true,
      red: true,
      forceStereo: false,
      degradationPreference: "balanced",
      simulcast: true,
      videoEncoding: { maxBitrate: 1_500_000, maxFramerate: 30 },
    },
  };
  if (mode === "limited") {
    base.videoCaptureDefaults = { resolution: { width: 640, height: 480, frameRate: 24 } };
    base.publishDefaults = {
      ...base.publishDefaults,
      videoEncoding: { maxBitrate: 600_000, maxFramerate: 24 },
      videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    };
  } else if (mode === "extreme") {
    base.videoCaptureDefaults = { resolution: { width: 256, height: 144, frameRate: 12 } };
    base.publishDefaults = {
      ...base.publishDefaults,
      videoEncoding: { maxBitrate: 110_000, maxFramerate: 12 },
      videoSimulcastLayers: [VideoPresets.h180],
    };
  }
  return base;
}

/**
 * Applies camera constraints and sender limits without renegotiating the room.
 * restartTrack is only used when native track constraints are unavailable.
 */
export async function applyCaptureProfile(
  room: Room | null,
  target: CaptureProfileName,
  appliedRef: React.MutableRefObject<CaptureProfileName | null>
): Promise<void> {
  if (!room || appliedRef.current === target) return;
  const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
  const track = pub?.track;
  if (!track || track.kind !== "video") return;
  const local = track as {
    restartTrack?: (o?: { resolution?: { width: number; height: number; frameRate?: number } }) => Promise<void>;
    mediaStreamTrack?: MediaStreamTrack;
  };
  const profile = CAPTURE_PROFILES[target];
  let captureApplied = false;
  if (local.mediaStreamTrack?.applyConstraints) {
    try {
      await local.mediaStreamTrack.applyConstraints({
        width: { ideal: profile.resolution.width },
        height: { ideal: profile.resolution.height },
        frameRate: { ideal: profile.resolution.frameRate },
      });
      captureApplied = true;
    } catch {
      if (!local.restartTrack) return;
    }
  }
  if (!captureApplied) {
    if (!local.restartTrack) return;
    try {
      await local.restartTrack({ resolution: profile.resolution });
      captureApplied = true;
    } catch {
      return;
    }
  }

  const sender = enginesOf(room)?.publisher?.getSenders?.()
    .find((candidate) => candidate.track?.kind === "video");
  if (sender?.getParameters && sender.setParameters) {
    try {
      const parameters = sender.getParameters();
      if (parameters.encodings?.length) {
        const layerBitrate = Math.round(profile.maxBitrate / parameters.encodings.length);
        parameters.encodings = parameters.encodings.map((encoding) => ({
          ...encoding,
          maxBitrate: layerBitrate,
          maxFramerate: profile.resolution.frameRate,
        }));
        await sender.setParameters(parameters);
      }
    } catch (error) {
      console.warn("[call-quality] could not update video bitrate:", error);
    }
  }
  if (captureApplied) appliedRef.current = target;
}
