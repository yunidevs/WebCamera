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
import { api } from "@/lib/api";
import { Button } from "@/components/ui";
import { useNetStore, type NetMode } from "@/lib/network";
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
  partnerName?: string;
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
      className={`flex h-12 w-12 items-center justify-center rounded-full border transition active:scale-95 ${
        danger
          ? "border-red-500/50 bg-red-500/20 text-red-300 hover:bg-red-500/30"
          : active === false
            ? "border-white/20 bg-white/10 text-white/60 hover:bg-white/20"
            : "border-white/20 bg-white/10 text-white hover:bg-white/20"
      }`}
    >
      {children}
    </button>
  );
}

const MicIcon = ({ off }: { off?: boolean }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
    <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
    <line x1="3" y1="3" x2="21" y2="21" opacity={off ? 1 : 0} />
  </svg>
);
const CamIcon = ({ off }: { off?: boolean }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M23 7l-7 5 7 5V7z" />
    <rect x="1" y="5" width="15" height="14" rx="2" />
    {off && <line x1="3" y1="3" x2="21" y2="21" />}
  </svg>
);
const NextIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" /></svg>
);
const StopIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
);
const ChatIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
);
const ReportIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>
);

export function CallRoom({
  sessionId,
  tokenEndpoint,
  partnerName,
  showNext = false,
  onNext,
  onEnded,
  onReport,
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
  const [pipOffset, setPipOffset] = useState({ x: 0, y: 0 });
  const [pipDragging, setPipDragging] = useState(false);
  const pipDrag = useRef<{ px: number; py: number; bx: number; by: number; w: number; h: number } | null>(null);
  const endedRef = useRef(false);
  const appliedProfile = useRef<CaptureProfileName | null>(null);
  const netMode = useNetStore((s) => s.mode);
  const quality = useCallQuality(roomRef, state === "connected" || state === "reconnecting");
  const [qualityNotice, setQualityNotice] = useState("");
  const prevTargetProfile = useRef<CaptureProfileName | null>(null);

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
    setState(s);
    void cleanup();
  }, [cleanup]);

  // ---- connect ----
  useEffect(() => {
    let cancelled = false;
    // Options depend on the detected network mode at join time; mid-call
    // adaptation is handled by useCallQuality + applyCaptureProfile.
    const room = new Room(roomOptionsForNetMode(useNetStore.getState().mode));
    roomRef.current = room;
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __vynkRoom?: Room }).__vynkRoom = room;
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
        setRemoteUp(true);
        attachRemoteTrack(track);
      }
    });
    room.on(RoomEvent.ParticipantConnected, () => { if (isActive()) setRemoteUp(true); });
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
          setErrorMsg("Se denegaron los permisos de cámara o micrófono.");
          setState("permission-denied");
        } else {
          setErrorMsg(msg || "No se pudo conectar a la llamada.");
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

  // timer
  useEffect(() => {
    if (state !== "connected") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  // ---- adaptive quality: pick the worse of (network mode, measured call quality)
  const PROFILE_RANK: Record<CaptureProfileName, number> = { high: 0, medium: 1, low: 2, minimal: 3 };
  useEffect(() => {
    if (state !== "connected") return;
    const byNet = profileForNetMode(netMode);
    const byCall = profileForQuality(quality.quality);
    const target = PROFILE_RANK[byCall] > PROFILE_RANK[byNet] ? byCall : byNet;
    if (appliedProfile.current == null) {
      // Seed with the join-time baseline so we don't restartTrack() for nothing.
      appliedProfile.current = byNet;
      if (target !== byNet) {
        void applyCaptureProfile(roomRef.current, target, appliedProfile).then(() => {
          setQualityNotice("Conexión limitada: reduciendo calidad de video para mantener la llamada.");
          setTimeout(() => setQualityNotice(""), 5000);
        });
      }
      return;
    }
    if (target !== appliedProfile.current) {
      const downgraded = PROFILE_RANK[target] > PROFILE_RANK[appliedProfile.current];
      void applyCaptureProfile(roomRef.current, target, appliedProfile).then(() => {
        if (downgraded) {
          setQualityNotice("Conexión lenta detectada: bajando la calidad de video.");
          setTimeout(() => setQualityNotice(""), 5000);
        }
      });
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
          setQualityNotice("Audio solamente: la conexión no permite video. Se reactivará solo.");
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
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
        <p className="text-xl font-semibold">{state === "partner-left" ? "Tu pareja salió de la llamada" : "Llamada finalizada"}</p>
        <Button onClick={() => onEnded?.()}>Volver</Button>
      </div>
    );
  }
  if (state === "permission-denied" || state === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
        <p className="text-xl font-semibold">{state === "permission-denied" ? "Permisos requeridos" : "Error de conexión"}</p>
        <p className="max-w-md text-text-dim">{errorMsg}</p>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => window.location.reload()}>Reintentar</Button>
          <Button variant="ghost" onClick={() => onEnded?.()}>Salir</Button>
        </div>
      </div>
    );
  }

  // ---------- in-call UI ----------
  // Two <video> elements keep their attached tracks; swapping only swaps which
  // container is fullscreen vs PiP (same technique as WhatsApp).
  const fullscreenCls = "absolute inset-0";
  const pipBaseCls =
    "absolute z-10 touch-none select-none overflow-hidden rounded-2xl border border-white/25 shadow-2xl transition-all duration-300";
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
    <div className="relative h-full w-full overflow-hidden bg-black">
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

      {/* Local video — PiP unless swapped to fullscreen (mirrored like WhatsApp) */}
      <div
        className={`${localCls} ${swapped ? "" : "cursor-grab active:cursor-grabbing"} ${!swapped && pipDragging ? "transition-none" : ""}`}
        {...(swapped ? {} : pipInteraction)}
        onDoubleClick={() => setSwapped((v) => !v)}
        role={swapped ? undefined : "button"}
        aria-label="Swap cameras"
      >
        <video
          ref={localVideoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${swapped ? "-scale-x-100" : ""}`}
        />
        {(!camOn || videoSuspended) && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface-2 text-3xl font-bold text-text-dim">
            {(partnerName ?? "Y")[0]?.toUpperCase()}
          </div>
        )}
        {/* swap button on the PiP */}
        {!swapped && (
          <button
            onClick={(e) => { e.stopPropagation(); setSwapped(true); }}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Show my camera fullscreen"
            className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 16V4m0 0L3 8m4-4l4 4" /><path d="M17 8v12m0 0l4-4m-4 4l-4-4" /></svg>
          </button>
        )}
      </div>

      {/* Transient notice when quality is reduced automatically */}
      {qualityNotice && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-4">
          <p className="rounded-full bg-black/70 px-4 py-2 text-center text-xs text-amber-200 backdrop-blur">
            {qualityNotice}
          </p>
        </div>
      )}

      {/* Status overlays (partner connecting / waiting / reconnecting) */}
      <>
          {state === "connecting" && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/90">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-text-dim">Conectando{partnerName ? ` con ${partnerName}` : ""}…</p>
            </div>
          )}
          {state === "reconnecting" && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/80">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-accent border-t-transparent" />
              <p className="text-text-dim">Reconectando…</p>
            </div>
          )}
          {state === "connected" && !remoteUp && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/80">
              <div className="h-10 w-10 animate-ping rounded-full bg-primary/30" />
              <p className="text-text-dim">Esperando a {partnerName ?? "tu pareja"}…</p>
            </div>
          )}
      </>

      {/* Top bar — overlaid on the main video */}
      <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-10">
        <div className="scrim-top safe-x flex items-center justify-between px-4 pb-6 pt-3">
          <div className="pointer-events-auto flex min-w-0 items-center gap-2">
            <span className="truncate rounded-xl bg-black/50 px-3 py-1.5 text-sm font-medium text-white backdrop-blur">
              {partnerName ?? "Partner"}
            </span>
            {state === "connected" && (
              <span className="rounded-xl bg-black/50 px-3 py-1.5 font-mono text-sm text-white backdrop-blur">
                {mm}:{ss}
              </span>
            )}
            {state === "connected" && ["fair", "poor", "bad"].includes(quality.quality) && (
              <span
                className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold backdrop-blur ${
                  quality.quality === "fair"
                    ? "bg-amber-500/25 text-amber-200"
                    : "bg-red-500/25 text-red-200"
                }`}
                title={quality.rttMs != null ? `RTT ${Math.round(quality.rttMs)} ms` : undefined}
              >
                {quality.quality === "fair" ? "Conexión aceptable" : quality.quality === "poor" ? "Conexión inestable" : "Conexión mala"}
              </span>
            )}
            {!micOn && (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-red-300 backdrop-blur" title="Micrófono silenciado">
                <MicIcon off />
              </span>
            )}
            {!camOn && (
              <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-black/50 text-red-300 backdrop-blur sm:flex" title="Cámara apagada">
                <CamIcon off />
              </span>
            )}
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            {swapped && (
              <button
                onClick={() => setSwapped(false)}
                className="flex h-10 items-center gap-1.5 rounded-full bg-black/50 px-3 text-xs font-medium text-white backdrop-blur transition hover:bg-black/70"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 16V4m0 0L3 8m4-4l4 4" /><path d="M17 8v12m0 0l4-4m-4 4l-4-4" /></svg>
                Swap
              </button>
            )}
            {onReport && (
              <button
                onClick={onReport}
                className="rounded-xl bg-black/50 px-3 py-2 text-sm text-red-300 backdrop-blur transition hover:bg-black/70"
              >
                Reportar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Control bar — overlaid on the main video */}
      <div className="scrim-bottom safe-bottom safe-x pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-4 pt-10">
        <div className="pointer-events-auto flex items-center justify-center gap-2.5 sm:gap-4">
          <IconBtn onClick={() => void toggleMic()} active={micOn} label={micOn ? "Silenciar micrófono" : "Activar micrófono"}>
            <MicIcon off={!micOn} />
          </IconBtn>
          <IconBtn onClick={() => void toggleCam()} active={camOn} label={camOn ? "Apagar cámara" : "Encender cámara"}>
            <CamIcon off={!camOn} />
          </IconBtn>
          {showNext && (
            <IconBtn onClick={() => onNext?.()} label="Siguiente persona">
              <NextIcon />
            </IconBtn>
          )}
          <IconBtn onClick={() => setShowDevices((v) => !v)} label="Dispositivos" active={showDevices}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </IconBtn>
          <button
            onClick={() => onEnded?.()}
            aria-label="Finalizar llamada"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white shadow-lg shadow-red-500/40 transition hover:bg-red-600 active:scale-95"
          >
            <StopIcon />
          </button>
        </div>
      </div>

      {/* Device picker — bottom sheet */}
      {showDevices && (
        <div className="safe-bottom safe-x absolute inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 max-h-[55dvh] overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-2xl sm:left-1/2 sm:right-auto sm:w-80 sm:-translate-x-1/2">
          <p className="mb-2 text-xs font-semibold uppercase text-text-dim">Cámara</p>
          {devices.filter((d) => d.kind === "videoinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "videoinput")} className="block w-full truncate rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-2">
              {d.label || `Camera ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          <p className="mb-2 mt-3 text-xs font-semibold uppercase text-text-dim">Micrófono</p>
          {devices.filter((d) => d.kind === "audioinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "audioinput")} className="block w-full truncate rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-2">
              {d.label || `Mic ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          {devices.length === 0 && <p className="text-sm text-text-dim">No se encontraron dispositivos.</p>}
        </div>
      )}
    </div>
  );
}
