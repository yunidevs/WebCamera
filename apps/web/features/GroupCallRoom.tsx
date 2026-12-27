"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  ConnectionState,
  type RemoteTrack,
  type RemoteParticipant,
  type LocalParticipant,
  type Participant,
} from "livekit-client";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/components/Avatar";
import { Mic, MicOff, Video, VideoOff, PhoneOff, Users, Copy, Crown, LogOut } from "lucide-react";
import { useNetStore } from "@/lib/network";
import {
  useCallQuality,
  applyCaptureProfile,
  profileForQuality,
  profileForNetMode,
  roomOptionsForNetMode,
  type CaptureProfileName,
} from "@/lib/webrtcQuality";

interface TileProps {
  name: string;
  avatarUrl?: string | null;
  isLocal?: boolean;
  micOn?: boolean;
  camOn?: boolean;
  speaking?: boolean;
  isCreator?: boolean;
  videoRef?: (el: HTMLVideoElement | null) => void;
  audioRef?: (el: HTMLAudioElement | null) => void;
  onKick?: () => void;
}

function Tile({ name, avatarUrl, isLocal, micOn = true, camOn = true, speaking, isCreator, videoRef, audioRef, onKick }: TileProps) {
  const { t } = useT();
  return (
    <div className={`relative h-full w-full overflow-hidden rounded-2xl bg-surface ring-1 transition ${speaking ? "ring-2 ring-primary-light" : "ring-white/10"}`}>
      {camOn ? (
        <video ref={videoRef} autoPlay playsInline muted={isLocal} className={`h-full w-full object-cover ${isLocal ? "-scale-x-100" : ""}`} />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-surface-2">
          <Avatar src={avatarUrl} name={name} className="h-16 w-16 rounded-full sm:h-20 sm:w-20" />
        </div>
      )}
      {!isLocal && <audio ref={audioRef} autoPlay />}
      <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 py-2">
        <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
          {isCreator && <Crown size={11} className="text-primary-light" />}
          {name}
          {micOn ? <Mic size={11} className="text-online" /> : <MicOff size={11} className="text-red-400" />}
          {camOn ? <Video size={11} className="text-online" /> : <VideoOff size={11} className="text-red-400" />}
        </span>
        {onKick && (
          <button onClick={onKick} className="rounded-full bg-black/50 p-1.5 text-red-300 hover:bg-red-500/30" title={t("group.kick")}>
            <LogOut size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

interface RemoteInfo {
  sid: string;
  userId: string;
  name: string;
  avatarUrl?: string | null;
  micOn: boolean;
  camOn: boolean;
  speaking: boolean;
}

export function GroupCallRoom({ sessionId, roomName, inviteCode, isCreator, onEnded }: {
  sessionId: string; roomName: string; inviteCode?: string | null; isCreator: boolean; onEnded: () => void;
}) {
  const roomRef = useRef<Room | null>(null);
  const [state, setState] = useState<"connecting" | "connected" | "reconnecting" | "ended" | "error">("connecting");
  const [local, setLocal] = useState({ micOn: true, camOn: true });
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [showParticipants, setShowParticipants] = useState(false);
  const [copied, setCopied] = useState(false);
  const videoEls = useRef(new Map<string, HTMLVideoElement>());
  const audioEls = useRef(new Map<string, HTMLAudioElement>());
  const localVideoEl = useRef<HTMLVideoElement | null>(null);
  const presenceFailureReported = useRef(false);
  const endedRef = useRef(false);
  const appliedProfile = useRef<CaptureProfileName | null>(null);
  const netMode = useNetStore((s) => s.mode);
  const { t } = useT();
  const quality = useCallQuality(roomRef, state === "connected" || state === "reconnecting");
  const [qualityNotice, setQualityNotice] = useState("");
  const autoMutedVideo = useRef(false);
  const badVideoStreak = useRef(0);
  const goodStreak = useRef(0);
  const [videoSuspended, setVideoSuspended] = useState(false);

  const syncParticipants = useCallback((room: Room) => {
    const speakers = new Set(room.activeSpeakers.map((p) => p.identity));
    const list: RemoteInfo[] = [];
    room.remoteParticipants.forEach((p: RemoteParticipant) => {
      const camPub = p.getTrackPublication(Track.Source.Camera);
      const micPub = p.getTrackPublication(Track.Source.Microphone);
      list.push({
        sid: p.sid,
        userId: p.identity,
        name: p.name || p.identity,
        avatarUrl: (p.metadata ? (JSON.parse(p.metadata) as { avatarUrl?: string }).avatarUrl : undefined),
        micOn: !!micPub && !micPub.isMuted,
        camOn: !!camPub && !camPub.isMuted && camPub.track !== undefined,
        speaking: speakers.has(p.identity),
      });
    });
    setRemotes(list);
    // Local camera may publish after the tile mounted — attach whenever we sync
    const localCam = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (localCam && localVideoEl.current) localCam.attach(localVideoEl.current);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const room = new Room(roomOptionsForNetMode(useNetStore.getState().mode));
    roomRef.current = room;
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __promeethubRoom?: Room }).__promeethubRoom = room;
    }
    const isActive = () => roomRef.current === room && !cancelled;

    const bump = () => { if (isActive()) syncParticipants(room); };
    room.on(RoomEvent.TrackSubscribed, bump);
    room.on(RoomEvent.TrackUnsubscribed, bump);
    room.on(RoomEvent.TrackMuted, bump);
    room.on(RoomEvent.TrackUnmuted, bump);
    room.on(RoomEvent.ParticipantConnected, bump);
    room.on(RoomEvent.ParticipantDisconnected, bump);
    room.on(RoomEvent.ParticipantMetadataChanged, bump);
    room.on(RoomEvent.ActiveSpeakersChanged, bump);
    room.on(RoomEvent.LocalTrackPublished, bump);
    room.on(RoomEvent.LocalTrackUnpublished, bump);
    room.on(RoomEvent.Reconnecting, () => { if (isActive()) setState("reconnecting"); });
    room.on(RoomEvent.Reconnected, () => { if (isActive()) { setState("connected"); syncParticipants(room); } });
    room.on(RoomEvent.Disconnected, () => { if (isActive()) setState("ended"); });

    (async () => {
      try {
        void navigator.mediaDevices?.getUserMedia({ video: true, audio: true }).then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
        const creds = await api.post<{ token: string; url: string }>(`/calls/${sessionId}/token`);
        if (cancelled || roomRef.current !== room) return;
        await room.connect(creds.url, creds.token);
        if (cancelled || roomRef.current !== room) { await room.disconnect(); return; }
        await Promise.all([room.localParticipant.setCameraEnabled(true), room.localParticipant.setMicrophoneEnabled(true)]);
        if (cancelled || roomRef.current !== room) { await room.disconnect(); return; }
        setState("connected");
        syncParticipants(room);
      } catch {
        if (isActive()) setState("error");
      }
    })();

    return () => { cancelled = true; void room.disconnect().catch(() => {}); roomRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (state !== "connected") return;
    const heartbeat = () => {
      void api.post(`/rooms/${sessionId}/presence`).then(() => {
        presenceFailureReported.current = false;
      }).catch((error: unknown) => {
        if (!presenceFailureReported.current) {
          console.warn("[group-room] presence heartbeat failed:", error);
          presenceFailureReported.current = true;
        }
      });
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 20_000);
    return () => window.clearInterval(timer);
  }, [sessionId, state]);

  useEffect(() => {
    if (state !== "connected") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  // Adaptive capture quality — worse of (network mode, measured call quality)
  const PROFILE_RANK: Record<CaptureProfileName, number> = { high: 0, medium: 1, low: 2, minimal: 3 };
  useEffect(() => {
    if (state !== "connected" && state !== "reconnecting") return;
    const byNet = profileForNetMode(netMode);
    const byCall = state === "reconnecting" ? "minimal" : profileForQuality(quality.quality);
    const target = PROFILE_RANK[byCall] > PROFILE_RANK[byNet] ? byCall : byNet;
    if (appliedProfile.current == null) {
      appliedProfile.current = byNet;
      if (target !== byNet) {
        void applyCaptureProfile(roomRef.current, target, appliedProfile).then(() => {
          setQualityNotice(t("group.noticeLimited"));
          setTimeout(() => setQualityNotice(""), 5000);
        });
      }
      if (netMode !== "good") {
        setQualityNotice(netMode === "extreme" ? t("call.noticeSlow") : t("group.noticeLimited"));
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
    }
  }, [state, netMode, quality.quality]); // eslint-disable-line react-hooks/exhaustive-deps

  // Audio-only fallback on sustained bad quality
  useEffect(() => {
    if (state !== "connected") return;
    const room = roomRef.current;
    if (!room) return;
    if (quality.quality === "bad") {
      goodStreak.current = 0;
      badVideoStreak.current += 1;
      if (badVideoStreak.current >= 2 && local.camOn && !autoMutedVideo.current) {
        autoMutedVideo.current = true;
        setVideoSuspended(true);
        void room.localParticipant.setCameraEnabled(false).then(() => {
          setQualityNotice(t("call.noticeAudioOnly"));
          setTimeout(() => setQualityNotice(""), 6000);
        }).catch(() => { autoMutedVideo.current = false; setVideoSuspended(false); });
      }
    } else if (quality.quality === "excellent" || quality.quality === "good" || quality.quality === "fair") {
      badVideoStreak.current = 0;
      goodStreak.current += 1;
      if (autoMutedVideo.current && local.camOn && goodStreak.current >= 3) {
        autoMutedVideo.current = false;
        goodStreak.current = 0;
        setVideoSuspended(false);
        void room.localParticipant.setCameraEnabled(true).catch(() => {});
      }
    } else {
      goodStreak.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality.quality, state, local.camOn]);

  const toggle = useCallback(async (kind: "mic" | "cam") => {
    const room = roomRef.current;
    if (!room) return;
    const p: LocalParticipant = room.localParticipant;
    if (kind === "mic") {
      const next = !local.micOn;
      await p.setMicrophoneEnabled(next);
      setLocal((l) => ({ ...l, micOn: next }));
    } else {
      const next = !local.camOn;
      autoMutedVideo.current = false;
      setVideoSuspended(false);
      await p.setCameraEnabled(next);
      setLocal((l) => ({ ...l, camOn: next }));
    }
    syncParticipants(room);
  }, [local, syncParticipants]);

  const copyInvite = useCallback(() => {
    void navigator.clipboard.writeText(`${window.location.origin}/rooms/join/${inviteCode}`);
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }, [inviteCode]);

  const leave = useCallback(async (end = false) => {
    if (end) await api.post(`/rooms/${sessionId}/end`).catch(() => {});
    else await api.post(`/rooms/${sessionId}/leave`).catch(() => {});
    onEnded();
  }, [sessionId, onEnded]);

  const kick = useCallback(async (userId: string) => {
    await api.post(`/rooms/${sessionId}/leave`, { kickUserId: userId }).catch(() => {});
    const room = roomRef.current; if (room) syncParticipants(room);
  }, [sessionId, syncParticipants]);

  const total = remotes.length + 1;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  const localTile = (
    <Tile
      name={t("group.you")}
      isLocal
      micOn={local.micOn}
      camOn={local.camOn && !videoSuspended}
      videoRef={(el) => {
        localVideoEl.current = el;
        const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
        if (el && track) track.attach(el);
      }}
    />
  );

  const remoteTile = (r: RemoteInfo, extraCls = "") => (
    <div key={r.sid} className={`relative h-full min-h-0 ${extraCls}`}>
      <Tile
        name={r.name}
        avatarUrl={r.avatarUrl}
        micOn={r.micOn}
        camOn={r.camOn}
        speaking={r.speaking}
        videoRef={(el) => {
          if (!el) { videoEls.current.delete(r.sid); return; }
          videoEls.current.set(r.sid, el);
          const p = roomRef.current?.remoteParticipants.get(r.userId);
          p?.trackPublications.forEach((pub) => {
            if (pub.kind === Track.Kind.Video && pub.track) pub.track.attach(el);
          });
        }}
        audioRef={(el) => {
          if (!el) { audioEls.current.delete(r.sid); return; }
          audioEls.current.set(r.sid, el);
          const p = roomRef.current?.remoteParticipants.get(r.userId);
          p?.trackPublications.forEach((pub) => {
            if (pub.kind === Track.Kind.Audio && pub.track) pub.track.attach(el);
          });
        }}
        onKick={isCreator ? () => void kick(r.userId) : undefined}
      />
    </div>
  );

  // Adaptive layout: 1 = solo, 2 = remote main + local PiP,
  // 3-4 = 2x2 (3 gets a featured top tile; single row when the screen is short,
  // e.g. phone landscape), 5-6 = 2x3/3x2, 7-8 = 2x4/4x2.
  const solo = total === 1;
  const duo = total === 2;
  const short = "[@media(max-height:540px)]";
  const gridCls =
    total === 3
      ? `grid-cols-2 grid-rows-2 ${short}:grid-cols-3 ${short}:grid-rows-1`
      : total === 4
        ? `grid-cols-2 grid-rows-2 ${short}:grid-cols-4 ${short}:grid-rows-1`
        : total <= 6
          ? "portrait:grid-cols-2 portrait:grid-rows-3 landscape:grid-cols-3 landscape:grid-rows-2"
          : "portrait:grid-cols-2 portrait:grid-rows-4 landscape:grid-cols-4 landscape:grid-rows-2";

  if (state === "ended" || state === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
        <p className="text-xl font-semibold">{state === "ended" ? t("group.roomEnded") : t("group.connectionError")}</p>
        <button onClick={onEnded} className="min-h-11 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-white">{t("group.backToRooms")}</button>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {/* video area */}
      {solo ? (
        <div className="absolute inset-0">{localTile}</div>
      ) : duo ? (
        <>
          <div className="absolute inset-0">{remotes[0] && remoteTile(remotes[0])}</div>
          <div className="absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-3 z-10 aspect-[4/5] w-[clamp(112px,32vw,190px)] overflow-hidden rounded-[var(--radius-card)] border border-white/15 shadow-[var(--shadow-lift)] md:right-5 md:bottom-32 md:w-52">
            {localTile}
          </div>
        </>
      ) : (
        <div className={`absolute inset-0 grid gap-2 p-2 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] ${gridCls}`}>
          {remotes.map((r, i) => remoteTile(r, total === 3 && i === 0 ? `col-span-2 ${short}:col-span-1` : ""))}
          <div className="relative h-full min-h-0">{localTile}</div>
        </div>
      )}

      {/* top bar — overlaid */}
      <div className="scrim-top safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-20 px-4 pb-5 pt-3">
        <div className="pointer-events-auto flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full bg-black/45 px-3.5 py-1.5 text-sm text-white ring-1 ring-white/15 backdrop-blur-md"><Users size={14} /> {total}/8</span>
            {state === "connected" && <span className="rounded-full bg-black/45 px-3.5 py-1.5 font-mono text-xs tabular-nums text-white/85 ring-1 ring-white/15 backdrop-blur-md">{mm}:{ss}</span>}
            {state === "reconnecting" && <span className="rounded-full bg-warning/15 px-3.5 py-1.5 text-xs font-medium text-warning ring-1 ring-warning/30 backdrop-blur-md">{t("call.reconnecting")}</span>}
            {state === "connected" && (netMode !== "good" || ["fair", "poor", "bad"].includes(quality.quality)) && (
              <span className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 backdrop-blur-md ${quality.quality === "fair" ? "bg-warning/15 text-warning ring-warning/30" : "bg-red-500/20 text-red-200 ring-red-300/30"}`}>
                {t("call.connectionSlow")}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={copyInvite} className="focus-ring flex min-h-10 items-center gap-1.5 rounded-full bg-black/45 px-3.5 py-2 text-xs font-medium text-white ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/65">
              <Copy size={13} /> {copied ? t("group.copied") : t("group.invite")}
            </button>
            <button onClick={() => setShowParticipants((v) => !v)} className="focus-ring min-h-10 rounded-full bg-black/45 px-3.5 py-2 text-xs font-medium text-white ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/65">{t("group.participantsToggle")}</button>
          </div>
        </div>
      </div>

      {/* participants panel — bottom sheet on mobile, side panel on desktop */}
      {showParticipants && (
        <div className="safe-x safe-bottom absolute inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 max-h-[45dvh] overflow-y-auto rounded-2xl border border-border bg-surface p-3 shadow-2xl sm:inset-x-auto sm:right-4 sm:top-20 sm:bottom-auto sm:w-72 sm:max-h-[70dvh]">
          <p className="mb-2 text-xs font-semibold uppercase text-text-dim">{t("group.participants", { count: total })}</p>
          <p className="flex items-center gap-2 py-1.5 text-sm"><span className="h-2 w-2 rounded-full bg-online" /> {t("group.you")} {isCreator && <Crown size={11} className="text-primary-light" />}</p>
          {remotes.map((r) => (
            <p key={r.sid} className="flex items-center justify-between py-1.5 text-sm">
              <span className="flex min-w-0 items-center gap-2 truncate"><span className="h-2 w-2 shrink-0 rounded-full bg-online" /> {r.name}</span>
              {isCreator && <button onClick={() => void kick(r.userId)} className="shrink-0 text-xs text-danger hover:underline">{t("group.kick")}</button>}
            </p>
          ))}
        </div>
      )}

      {qualityNotice && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-4">
          <p className="rounded-full bg-black/70 px-4 py-2 text-center text-xs text-warning backdrop-blur">{qualityNotice}</p>
        </div>
      )}

      {/* controls — overlaid */}
      <div className="scrim-bottom safe-bottom safe-x pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4 pb-4 pt-10">
        <div className="pointer-events-auto flex items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-bg/70 p-2 shadow-[var(--shadow-lift)] backdrop-blur-md sm:gap-3">
          <button onClick={() => void toggle("mic")} aria-label={local.micOn ? t("group.mute") : t("group.unmute")} className={`focus-ring flex h-12 w-12 items-center justify-center rounded-full transition-all duration-200 active:scale-90 ${local.micOn ? "bg-white/12 text-white ring-1 ring-white/15 hover:bg-white/25" : "bg-danger/25 text-red-300 ring-1 ring-danger/50 hover:bg-danger/35"}`}>
            {local.micOn ? <Mic size={18} /> : <MicOff size={18} />}
          </button>
          <button onClick={() => void toggle("cam")} aria-label={local.camOn ? t("group.cameraOff") : t("group.cameraOn")} className={`focus-ring flex h-12 w-12 items-center justify-center rounded-full transition-all duration-200 active:scale-90 ${local.camOn ? "bg-white/12 text-white ring-1 ring-white/15 hover:bg-white/25" : "bg-danger/25 text-red-300 ring-1 ring-danger/50 hover:bg-danger/35"}`}>
            {local.camOn ? <Video size={18} /> : <VideoOff size={18} />}
          </button>
          {isCreator && (
            <button onClick={() => void leave(true)} className="focus-ring flex h-12 items-center gap-2 rounded-full border border-danger/50 bg-danger/20 px-4 text-sm font-medium text-red-300 transition hover:bg-danger/30" title={t("group.endRoomTitle")}>
              {t("group.endRoom")}
            </button>
          )}
          <button onClick={() => void leave(false)} aria-label={t("group.leave")} className="focus-ring flex h-14 w-14 items-center justify-center rounded-full bg-danger text-white shadow-lg shadow-danger/50 transition-all duration-200 hover:bg-red-500 active:scale-90">
            <PhoneOff size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
