"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  ConnectionState,
  AudioPresets,
  VideoPresets,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
} from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SkipForward,
  Settings2,
  PhoneOff,
  Flag,
  Repeat,
  SwitchCamera,
} from "lucide-react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/stores/auth";
import { useNetStore, type NetMode } from "@/lib/network";
import { getCallDirection, clearCallDirection } from "@/lib/callPartner";
import { startCallTone, stopCallTone } from "@/lib/callTone";
import {
  useCallQuality,
  applyCaptureProfile,
  profileForQuality,
  profileForNetMode,
  roomOptionsForNetMode,
  type CaptureProfileName,
} from "@/lib/webrtcQuality";

type CallState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "partner-left"
  | "ended"
  | "permission-denied"
  | "error";

interface Props {
  sessionId: string;
  tokenEndpoint: string;
  billingEndpoint?: string;
  partnerName?: string;
  partnerAvatarUrl?: string | null;
  partnerGender?: string | null;
  showNext?: boolean;
  onNext?: () => void;
  onEnded?: () => void;
  onReport?: () => void;
  children?: React.ReactNode; // e.g. chat panel
}

function IconBtn({
  onClick,
  active,
  danger,
  label,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : !active}
      className={`focus-ring flex h-12 w-12 items-center justify-center rounded-full transition-all duration-200 active:scale-90 ${
        danger
          ? "bg-danger text-white shadow-lg shadow-danger/40 hover:bg-red-500"
          : active === false
            ? "bg-danger/20 text-red-300 ring-1 ring-danger/50 hover:bg-danger/30"
            : "bg-white/12 text-white ring-1 ring-white/15 backdrop-blur-md hover:bg-white/25"
      }`}
    >
      {children}
    </button>
  );
}

export function CallRoom({
  sessionId,
  tokenEndpoint,
  billingEndpoint,
  partnerName,
  partnerAvatarUrl,
  partnerGender,
  showNext = false,
  onNext,
  onEnded,
  onReport,
  children,
}: Props) {
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<Room | null>(null);

  const [state, setState] = useState<CallState>("connecting");
  const [remoteUp, setRemoteUp] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [showDevices, setShowDevices] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [pipOffset, setPipOffset] = useState({ x: 0, y: 0 });
  const [pipDragging, setPipDragging] = useState(false);
  const pipDrag = useRef<{ px: number; py: number; bx: number; by: number; w: number; h: number } | null>(null);
  const endedRef = useRef(false);
  const appliedProfile = useRef<CaptureProfileName | null>(null);
  const netMode = useNetStore((s) => s.mode);
  const currentUser = useAuth((s) => s.user);
  const { t } = useT();
  const quality = useCallQuality(roomRef, state === "connected" || state === "reconnecting");
  const [qualityNotice, setQualityNotice] = useState("");
  const prevTargetProfile = useRef<CaptureProfileName | null>(null);
  const controlsVisibleRef = useRef(true);
  const controlsInteractingRef = useRef(false);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showDevicesRef = useRef(false);
  showDevicesRef.current = showDevices;

  const clearControlsTimer = useCallback(() => {
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
  }, []);

  const setControls = useCallback((visible: boolean) => {
    controlsVisibleRef.current = visible;
    setControlsVisible(visible);
  }, []);

  const scheduleControlsHide = useCallback(() => {
    clearControlsTimer();
    controlsTimerRef.current = setTimeout(() => {
      if (!controlsInteractingRef.current && !showDevicesRef.current) setControls(false);
    }, 4500);
  }, [clearControlsTimer, setControls]);

  const revealControls = useCallback(() => {
    setControls(true);
    scheduleControlsHide();
  }, [scheduleControlsHide, setControls]);

  const toggleStageControls = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("[data-call-controls], button, input, a")) return;
    if (controlsVisibleRef.current) {
      clearControlsTimer();
      setControls(false);
    } else {
      revealControls();
    }
  };

  const beginControlsInteraction = () => {
    controlsInteractingRef.current = true;
    clearControlsTimer();
  };

  const endControlsInteraction = () => {
    controlsInteractingRef.current = false;
    scheduleControlsHide();
  };

  const handleControlsBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) scheduleControlsHide();
  };

  useEffect(() => {
    setControls(true);
    scheduleControlsHide();
    return clearControlsTimer;
  }, [clearControlsTimer, scheduleControlsHide, setControls, sessionId, state]);

  const cleanup = useCallback(async () => {
    const r = roomRef.current;
    roomRef.current = null;
    if (r) {
      try { await r.disconnect(); } catch { /* already disconnected */ }
    }
  }, []);

  const finish = useCallback((s: CallState) => {
    if (endedRef.current) return;
    endedRef.current = true;
    stopCallTone(sessionId);
    setState(s);
    void cleanup();
  }, [cleanup, sessionId]);

  useEffect(() => {
    if (!billingEndpoint || state !== "connected") return;
    const heartbeat = async () => {
      try {
        const result = await api.post<{ exhausted?: boolean; billedCredits: number }>(billingEndpoint);
        if (result.exhausted) {
          setErrorMsg("Saldo agotado. La llamada finalizará.");
          await api.post(billingEndpoint.replace(/\/billing$/, "/end"), { reason: "leave" });
          finish("ended");
        }
      } catch {
        // Billing failures are retried by the next heartbeat; the call remains
        // server-authoritative and never trusts browser time.
      }
    };
    void heartbeat();
    const timer = window.setInterval(() => void heartbeat(), 30_000);
    return () => window.clearInterval(timer);
  }, [billingEndpoint, finish, state]);

  // ---- connect ----
  useEffect(() => {
    let cancelled = false;
    // Options depend on the detected network mode at join time; mid-call
    // adaptation is handled by useCallQuality + applyCaptureProfile.
    const room = new Room(roomOptionsForNetMode(useNetStore.getState().mode));
    roomRef.current = room;
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __promeethubRoom?: Room }).__promeethubRoom = room;
    }
    // StrictMode dev double-mounts effects: ignore events from stale rooms
    const isActive = () => roomRef.current === room && !cancelled;

    const attachRemoteTrack = (track: RemoteTrack) => {
      if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
        track.attach(remoteVideoRef.current);
      } else if (track.kind === Track.Kind.Audio && remoteAudioRef.current) {
        track.attach(remoteAudioRef.current);
      }
    };

    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub: RemoteTrackPublication, _p: RemoteParticipant) => {
      if (isActive()) {
        stopCallTone(sessionId);
        setRemoteUp(true);
        attachRemoteTrack(track);
      }
    });
    room.on(RoomEvent.ParticipantConnected, () => {
      if (isActive()) {
        stopCallTone(sessionId);
        setRemoteUp(true);
      }
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => track.detach());
    room.on(RoomEvent.LocalTrackPublished, (pub) => {
      if (isActive() && pub.kind === Track.Kind.Video && localVideoRef.current && pub.track) {
        pub.track.attach(localVideoRef.current);
      }
    });
    room.on(RoomEvent.ParticipantDisconnected, () => { if (isActive()) setState("partner-left"); });
    room.on(RoomEvent.SignalReconnecting, () => { if (isActive()) setState("reconnecting"); });
    room.on(RoomEvent.Reconnecting, () => { if (isActive()) setState("reconnecting"); });
    room.on(RoomEvent.Reconnected, () => { if (isActive()) setState("connected"); });
    room.on(RoomEvent.Disconnected, () => { if (isActive()) finish("ended"); });
    room.on(RoomEvent.ConnectionStateChanged, (s: ConnectionState) => {
      if (isActive() && s === ConnectionState.Disconnected) finish("ended");
    });

    async function start() {
      try {
        // Warm up camera/mic permission while signaling connects — the browser
        // prompt overlaps with token fetch + LiveKit handshake instead of
        // serializing after it. Tracks are stopped; LiveKit re-acquires them
        // instantly once permission is granted.
        void navigator.mediaDevices
          ?.getUserMedia({ video: true, audio: true })
          .then((s) => s.getTracks().forEach((t) => t.stop()))
          .catch(() => { /* handled by setCameraEnabled below */ });

        const creds = await api.post<{ token: string; url: string }>(tokenEndpoint);
        if (cancelled || roomRef.current !== room) return;
        await room.connect(creds.url, creds.token);
        if (cancelled || roomRef.current !== room) { await room.disconnect(); return; }
        // Camera+mic in parallel — permission already granted by the warm-up
        await Promise.all([
          room.localParticipant.setCameraEnabled(true),
          room.localParticipant.setMicrophoneEnabled(true),
        ]);
        if (cancelled || roomRef.current !== room) { await room.disconnect(); return; }
        setState("connected");
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          setDevices(devs.filter((d) => d.kind === "videoinput" || d.kind === "audioinput"));
        } catch { /* device list optional */ }
      } catch (e) {
        if (cancelled || roomRef.current !== room) return;
        const name = (e as Error).name ?? "";
        const msg = (e as Error).message ?? "";
        if (name === "NotAllowedError" || /permission|denied/i.test(msg)) {
          setErrorMsg(t("call.permDenied"));
          setState("permission-denied");
        } else {
          setErrorMsg(msg || t("call.connectFailed"));
          setState("error");
        }
        void cleanup();
      }
    }
    void start();

    return () => {
      cancelled = true;
      void cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (getCallDirection() !== "outgoing") return;
    startCallTone(sessionId, "outgoing");
    const timeout = window.setTimeout(() => stopCallTone(sessionId), 60_000);
    return () => {
      window.clearTimeout(timeout);
      stopCallTone(sessionId);
      clearCallDirection();
    };
  }, [sessionId]);

  // timer
  useEffect(() => {
    if (state !== "connected") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  // ---- adaptive quality: pick the worse of (network mode, measured call quality)
  const PROFILE_RANK: Record<CaptureProfileName, number> = { high: 0, medium: 1, low: 2, minimal: 3 };
  useEffect(() => {
    if (state !== "connected" && state !== "reconnecting") return;
    const byNet = profileForNetMode(netMode);
    const byCall = state === "reconnecting" ? "minimal" : profileForQuality(quality.quality);
    const target = PROFILE_RANK[byCall] > PROFILE_RANK[byNet] ? byCall : byNet;
    if (appliedProfile.current == null) {
      // Seed with the join-time baseline to avoid changing capture unnecessarily.
      appliedProfile.current = byNet;
      if (target !== byNet) {
        void applyCaptureProfile(roomRef.current, target, appliedProfile).then(() => {
          setQualityNotice(t("call.noticeLimited"));
          setTimeout(() => setQualityNotice(""), 5000);
        });
      }
      if (netMode !== "good") {
        setQualityNotice(netMode === "extreme" ? t("call.noticeSlow") : t("call.noticeLimited"));
        setTimeout(() => setQualityNotice(""), 5000);
      }
      return;
    }
    if (target !== appliedProfile.current) {
      const current = appliedProfile.current;
      const downgraded = PROFILE_RANK[target] > PROFILE_RANK[current];
      const apply = () => applyCaptureProfile(roomRef.current, target, appliedProfile).then(() => {
        if (downgraded) {
          setQualityNotice(t("call.noticeSlow"));
          setTimeout(() => setQualityNotice(""), 5000);
        }
      });
      if (!downgraded) {
        const recovery = window.setTimeout(() => { void apply(); }, 9000);
        return () => window.clearTimeout(recovery);
      }
      void apply();
      prevTargetProfile.current = target;
    }
  }, [state, netMode, quality.quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- audio-only fallback: sustained "bad" quality drops video send entirely
  const autoMutedVideo = useRef(false);
  const badVideoStreak = useRef(0);
  const goodStreak = useRef(0);
  const [videoSuspended, setVideoSuspended] = useState(false);
  useEffect(() => {
    if (state !== "connected") return;
    const room = roomRef.current;
    if (!room) return;
    if (quality.quality === "bad") {
      goodStreak.current = 0;
      badVideoStreak.current += 1;
      if (badVideoStreak.current >= 2 && camOn && !autoMutedVideo.current) {
        autoMutedVideo.current = true;
        setVideoSuspended(true);
        void room.localParticipant.setCameraEnabled(false).then(() => {
          // keep camOn=true (user intent) — remote sees camera paused
          setQualityNotice(t("call.noticeAudioOnly"));
          setTimeout(() => setQualityNotice(""), 6000);
        }).catch(() => { autoMutedVideo.current = false; setVideoSuspended(false); });
      }
    } else if (quality.quality === "excellent" || quality.quality === "good" || quality.quality === "fair") {
      badVideoStreak.current = 0;
      goodStreak.current += 1;
      if (autoMutedVideo.current && camOn && goodStreak.current >= 3) {
        autoMutedVideo.current = false;
        goodStreak.current = 0;
        setVideoSuspended(false);
        void room.localParticipant.setCameraEnabled(true).catch(() => { /* retry next tick */ });
      }
    } else {
      goodStreak.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality.quality, state, camOn]);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micOn;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  }, [micOn]);

  const toggleCam = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camOn;
    // User took manual control — cancel any automatic video suspension.
    autoMutedVideo.current = false;
    setVideoSuspended(false);
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCamOn(next);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  }, [camOn]);

  const switchCamera = useCallback(async () => {
    const room = roomRef.current;
    const cameras = devices.filter((device) => device.kind === "videoinput");
    if (!room || cameras.length < 2) return;
    const currentDeviceId = room.localParticipant
      .getTrackPublication(Track.Source.Camera)
      ?.track?.mediaStreamTrack.getSettings().deviceId;
    const currentIndex = cameras.findIndex((device) => device.deviceId === currentDeviceId);
    const nextIndex = currentIndex < 0 ? 1 : (currentIndex + 1) % cameras.length;
    try {
      await room.switchActiveDevice("videoinput", cameras[nextIndex]!.deviceId);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  }, [devices]);

  const switchDevice = useCallback(async (deviceId: string, kind: "videoinput" | "audioinput") => {
    const room = roomRef.current;
    if (!room) return;
    try {
      if (kind === "videoinput") {
        await room.switchActiveDevice("videoinput", deviceId);
      } else {
        await room.switchActiveDevice("audioinput", deviceId);
      }
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  }, []);

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  // ---------- terminal / error states ----------
  if (state === "ended" || state === "partner-left") {
    return (
      <div className="relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden bg-bg p-6 text-center">
        <div className="pointer-events-none absolute left-1/2 top-1/3 h-[380px] w-[560px] -translate-x-1/2 rounded-full bg-primary/12 blur-[120px]" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft ring-1 ring-primary-light/25">
          <PhoneOff size={24} className="text-primary-light" />
        </div>
        <p className="relative font-display text-3xl font-medium">
          {state === "partner-left" ? t("call.partnerLeft") : t("call.ended")}
        </p>
        <Button onClick={() => onEnded?.()} className="relative">{t("call.back")}</Button>
      </div>
    );
  }
  if (state === "permission-denied" || state === "error") {
    return (
      <div className="relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden bg-bg p-6 text-center">
        <div className="pointer-events-none absolute left-1/2 top-1/3 h-[380px] w-[560px] -translate-x-1/2 rounded-full bg-danger/10 blur-[120px]" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-danger/15 ring-1 ring-danger/40">
          <VideoOff size={24} className="text-red-300" />
        </div>
        <div className="relative">
          <p className="font-display text-3xl font-medium">
            {state === "permission-denied" ? t("call.permissionsRequired") : t("call.connectionError")}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-text-dim">{errorMsg}</p>
        </div>
        <div className="relative flex gap-3">
          <Button variant="secondary" onClick={() => window.location.reload()}>{t("call.retry")}</Button>
          <Button variant="ghost" onClick={() => onEnded?.()}>{t("call.exit")}</Button>
        </div>
      </div>
    );
  }

  // ---------- in-call UI ----------
  // Two <video> elements keep their attached tracks; swapping only swaps which
  // container is fullscreen vs PiP (same technique as WhatsApp).
  const fullscreenCls = "absolute inset-0";
  const pipBaseCls =
    "absolute z-10 touch-none select-none overflow-hidden rounded-[var(--radius-card)] border border-white/15 shadow-[var(--shadow-lift)] transition-all duration-300";
  const pipPos =
    "right-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] w-[clamp(112px,32vw,190px)] aspect-[4/5] md:right-5 md:bottom-32 md:w-52";
  const remoteCls = swapped ? `${pipBaseCls} ${pipPos}` : fullscreenCls;
  const localCls = swapped ? fullscreenCls : `${pipBaseCls} ${pipPos}`;

  // Drag the PiP anywhere above the control bar (WhatsApp-style repositioning)
  const onPipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    pipDrag.current = { px: e.clientX, py: e.clientY, bx: r.x - pipOffset.x, by: r.y - pipOffset.y, w: r.width, h: r.height };
    setPipDragging(true);
    el.setPointerCapture(e.pointerId);
  };
  const onPipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = pipDrag.current;
    if (!d) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minX = 8;
    const maxX = Math.max(minX, vw - d.w - 8);
    const minY = 8;
    const maxY = Math.max(minY, vh - d.h - 132); // keep clear of the controls
    const nx = Math.min(Math.max(d.bx + e.clientX - d.px, minX), maxX);
    const ny = Math.min(Math.max(d.by + e.clientY - d.py, minY), maxY);
    setPipOffset({ x: nx - d.bx, y: ny - d.by });
  };
  const onPipPointerEnd = () => {
    pipDrag.current = null;
    setPipDragging(false);
  };
  const pipInteraction = {
    onPointerDown: onPipPointerDown,
    onPointerMove: onPipPointerMove,
    onPointerUp: onPipPointerEnd,
    onPointerCancel: onPipPointerEnd,
    style: { transform: `translate(${pipOffset.x}px, ${pipOffset.y}px)` },
  } as const;

  return (
    <div
      className="relative h-full w-full touch-manipulation overflow-hidden bg-black outline-none"
      onClick={toggleStageControls}
    >
      {/* Remote video — fullscreen unless swapped into the PiP slot */}
      <div className={`${remoteCls} ${swapped && pipDragging ? "transition-none" : ""}`} {...(swapped ? pipInteraction : {})}>
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="h-full w-full object-cover"
        />
      </div>
      {/* Hidden element that plays remote audio */}
      <audio ref={remoteAudioRef} autoPlay />

      {/* Local video — PiP unless swapped to fullscreen. Always mirrored: this is
          the self-view only; the remote track is never transformed, so the other
          participant always sees the true orientation. */}
      <div
        className={`${localCls} ${swapped ? "" : "cursor-grab active:cursor-grabbing"} ${!swapped && pipDragging ? "transition-none" : ""}`}
        {...(swapped ? {} : pipInteraction)}
        onDoubleClick={() => setSwapped((v) => !v)}
        role={swapped ? undefined : "button"}
        aria-label={t("call.swapCams")}
      >
        <video
          ref={localVideoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover"
        />
        {(!camOn || videoSuspended) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-2">
            <Avatar src={currentUser?.avatarUrl} name={currentUser?.displayName} gender={currentUser?.gender} className="h-20 w-20 rounded-full ring-1 ring-border" />
            <span className="text-xs font-medium uppercase tracking-[0.16em] text-text-faint">
              {t("call.camOffTitle")}
            </span>
          </div>
        )}
        {/* swap button on the PiP */}
        {!swapped && (
          <button
            onClick={(e) => { e.stopPropagation(); setSwapped(true); }}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label={t("call.showMyCam")}
            className={`focus-ring absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
          >
            <Repeat size={14} />
          </button>
        )}
      </div>

      {/* Transient notice when quality is reduced automatically */}
      {qualityNotice && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-4">
          <p className="rounded-full bg-black/70 px-4 py-2 text-center text-xs text-warning backdrop-blur">
            {qualityNotice}
          </p>
        </div>
      )}

      {/* Status overlays (partner connecting / waiting / reconnecting) */}
      {state === "connecting" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-bg/92">
          <div className="relative flex h-20 w-20 items-center justify-center">
            <Avatar src={partnerAvatarUrl} name={partnerName} gender={partnerGender} className="h-16 w-16 rounded-full" />
            <span className="absolute inset-0 animate-ping rounded-full border border-primary-light/35" />
          </div>
          <div className="text-center">
            <p className="font-display text-2xl font-medium text-text">
              {partnerName ?? t("common.partner")}
            </p>
            <p className="mt-1.5 text-sm text-text-dim">
              {t("call.connectingWith", { with: "" })}…
            </p>
          </div>
        </div>
      )}
      {state === "reconnecting" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-bg/80">
          <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-primary-light/25 border-t-primary-light" />
          <p className="text-sm font-medium text-text-dim">{t("call.reconnecting")}</p>
        </div>
      )}
      {state === "connected" && !remoteUp && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-bg/75">
          <div className="relative flex h-16 w-16 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-primary/30" />
            <Avatar src={partnerAvatarUrl} name={partnerName} gender={partnerGender} className="relative h-14 w-14 rounded-full ring-1 ring-primary-light/30" />
          </div>
          <p className="text-sm font-medium text-text-dim">{t("call.waitingFor", { name: partnerName ?? t("common.partner") })}</p>
        </div>
      )}

      {/* Top bar — overlaid on the main video */}
      <div
        data-call-controls
        className={`safe-top pointer-events-none absolute inset-x-0 top-0 z-10 transition-opacity duration-300 ${controlsVisible ? "opacity-100" : "opacity-0"}`}
        onClick={(event) => event.stopPropagation()}
        onPointerDownCapture={beginControlsInteraction}
        onPointerUpCapture={endControlsInteraction}
        onPointerCancelCapture={endControlsInteraction}
        onFocusCapture={revealControls}
        onBlurCapture={handleControlsBlur}
      >
        <div className={`scrim-top safe-x flex items-center justify-between px-4 pb-6 pt-3 ${controlsVisible ? "pointer-events-auto" : "pointer-events-none"}`}>
          <div className="pointer-events-auto flex min-w-0 items-center gap-2">
            <span className="flex min-w-0 items-center gap-2.5 rounded-full bg-black/45 py-1.5 pl-4 pr-3.5 text-sm font-medium text-white ring-1 ring-white/15 backdrop-blur-md">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-online" />
              <span className="truncate">{partnerName ?? t("common.partner")}</span>
            </span>
            {state === "connected" && (
              <span className="rounded-full bg-black/45 px-3.5 py-1.5 font-mono text-xs tabular-nums text-white/85 ring-1 ring-white/15 backdrop-blur-md">
                {mm}:{ss}
              </span>
            )}
            {state === "connected" && (netMode !== "good" || ["fair", "poor", "bad"].includes(quality.quality)) && (
              <span
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 backdrop-blur-md ${
                  quality.quality === "fair"
                    ? "bg-warning/15 text-warning ring-warning/30"
                    : "bg-red-500/20 text-red-200 ring-red-300/30"
                }`}
              >
                {t("call.connectionSlow")}
              </span>
            )}
            {!micOn && (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-danger/80 text-white backdrop-blur" title={t("call.micMuted")}>
                <MicOff size={14} />
              </span>
            )}
            {!camOn && (
              <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-danger/80 text-white backdrop-blur sm:flex" title={t("call.camOffTitle")}>
                <VideoOff size={14} />
              </span>
            )}
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            {swapped && (
              <button
                onClick={() => setSwapped(false)}
                className="focus-ring flex h-10 items-center gap-1.5 rounded-full bg-black/45 px-3.5 text-xs font-medium text-white ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/65"
              >
                <Repeat size={14} />
                {t("call.swap")}
              </button>
            )}
            {onReport && (
              <button
                onClick={onReport}
                className="focus-ring flex h-10 items-center gap-1.5 rounded-full bg-black/45 px-3.5 text-xs font-medium text-red-300 ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/65"
              >
                <Flag size={13} />
                {t("call.report")}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Control bar — overlaid on the main video */}
      <div
        data-call-controls
        data-testid="call-controls"
        className={`scrim-bottom safe-bottom safe-x pointer-events-none absolute inset-x-0 bottom-0 z-10 px-3 pb-3 pt-10 transition-opacity duration-300 sm:px-4 sm:pb-4 ${controlsVisible ? "opacity-100" : "opacity-0"}`}
        onClick={(event) => event.stopPropagation()}
        onPointerDownCapture={beginControlsInteraction}
        onPointerUpCapture={endControlsInteraction}
        onPointerCancelCapture={endControlsInteraction}
        onFocusCapture={revealControls}
        onBlurCapture={handleControlsBlur}
      >
        <div className={`mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/10 bg-bg/70 p-2 shadow-[var(--shadow-lift)] backdrop-blur-md sm:flex-nowrap sm:gap-3 ${controlsVisible ? "pointer-events-auto" : "pointer-events-none"}`}>
          <IconBtn onClick={() => void toggleMic()} active={micOn} label={micOn ? t("call.muteMic") : t("call.unmuteMic")}>
            {micOn ? <Mic size={20} /> : <MicOff size={20} />}
          </IconBtn>
          <IconBtn onClick={() => void toggleCam()} active={camOn} label={camOn ? t("call.camOff") : t("call.camOn")}>
            {camOn ? <Video size={20} /> : <VideoOff size={20} />}
          </IconBtn>
          {devices.filter((device) => device.kind === "videoinput").length > 1 && (
            <IconBtn onClick={() => void switchCamera()} label={t("call.switchCamera")}>
              <SwitchCamera size={20} />
            </IconBtn>
          )}
          {showNext && (
            <IconBtn onClick={() => onNext?.()} label={t("call.next")}>
              <SkipForward size={20} />
            </IconBtn>
          )}
          <IconBtn onClick={() => setShowDevices((v) => !v)} label={t("call.devices")} active={showDevices}>
            <Settings2 size={20} />
          </IconBtn>
          <button
            onClick={() => onEnded?.()}
            aria-label={t("call.endCall")}
            className="focus-ring flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-danger text-white shadow-lg shadow-danger/50 transition-all duration-200 hover:bg-red-500 hover:shadow-danger/60 active:scale-90"
          >
            <PhoneOff size={22} />
          </button>
        </div>
      </div>

      {/* Device picker — bottom sheet */}
      {showDevices && (
        <div
          data-call-controls
          className="safe-bottom safe-x absolute inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 max-h-[55dvh] overflow-y-auto rounded-3xl border border-border bg-surface/95 p-4 shadow-[var(--shadow-lift)] backdrop-blur-xl sm:left-1/2 sm:right-auto sm:w-80 sm:-translate-x-1/2"
          onClick={(event) => event.stopPropagation()}
          onPointerDownCapture={beginControlsInteraction}
          onPointerUpCapture={endControlsInteraction}
          onPointerCancelCapture={endControlsInteraction}
          onFocusCapture={revealControls}
          onBlurCapture={handleControlsBlur}
        >
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t("call.camera")}</p>
          {devices.filter((d) => d.kind === "videoinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "videoinput")} className="focus-ring block w-full truncate rounded-xl px-3 py-2.5 text-left text-sm text-text transition hover:bg-surface-2">
              {d.label || `${t("call.camera")} ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          <p className="mb-2 mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t("call.microphone")}</p>
          {devices.filter((d) => d.kind === "audioinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "audioinput")} className="focus-ring block w-full truncate rounded-xl px-3 py-2.5 text-left text-sm text-text transition hover:bg-surface-2">
              {d.label || `${t("call.microphone")} ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          {devices.length === 0 && <p className="text-sm text-text-dim">{t("call.noDevices")}</p>}
        </div>
      )}
      {children && (
        <div
          data-call-controls
          className={`absolute right-3 top-[calc(4.5rem+env(safe-area-inset-top))] z-20 transition-opacity duration-300 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
          onClick={(event) => event.stopPropagation()}
          onPointerDownCapture={beginControlsInteraction}
          onPointerUpCapture={endControlsInteraction}
          onPointerCancelCapture={endControlsInteraction}
          onFocusCapture={revealControls}
          onBlurCapture={handleControlsBlur}
        >
          {children}
        </div>
      )}
    </div>
  );
}
