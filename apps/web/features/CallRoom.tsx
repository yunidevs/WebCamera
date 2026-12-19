"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  ConnectionState,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
} from "livekit-client";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";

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
  const endedRef = useRef(false);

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
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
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
  return (
    <div className="relative flex h-full flex-col bg-black">
      {/* Remote video — full bleed */}
      <div className="relative flex-1 overflow-hidden">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* Hidden element that plays remote audio */}
        <audio ref={remoteAudioRef} autoPlay />
        {!camOn && null}

        {/* Partner-left / connecting overlays */}
        {state === "connecting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg/90">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-text-dim">Conectando{partnerName ? ` con ${partnerName}` : ""}…</p>
          </div>
        )}
        {state === "reconnecting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg/80">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-accent border-t-transparent" />
            <p className="text-text-dim">Reconectando…</p>
          </div>
        )}
        {state === "connected" && !remoteUp && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg/80">
            <div className="h-10 w-10 animate-ping rounded-full bg-primary/30" />
            <p className="text-text-dim">Esperando a {partnerName ?? "tu pareja"}…</p>
          </div>
        )}

        {/* Top bar */}
        <div className="absolute left-0 right-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent p-4">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-black/50 px-3 py-1.5 text-sm font-medium text-white">
              {partnerName ?? "Partner"}
            </span>
            {state === "connected" && (
              <span className="rounded-lg bg-black/50 px-3 py-1.5 font-mono text-sm text-white">
                {mm}:{ss}
              </span>
            )}
          </div>
          {onReport && (
            <button
              onClick={onReport}
              className="rounded-lg bg-black/50 px-3 py-1.5 text-sm text-red-300 hover:bg-black/70"
            >
              Reportar
            </button>
          )}
        </div>

        {/* Local PiP */}
        <div className="absolute bottom-24 right-4 w-32 overflow-hidden rounded-xl border border-white/20 shadow-lg md:bottom-28 md:w-44">
          <div className="relative aspect-video bg-surface-2">
            <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
            {!camOn && (
              <div className="absolute inset-0 flex items-center justify-center bg-surface-2 text-2xl font-bold text-text-dim">
                {(partnerName ?? "Y")[0]?.toUpperCase()}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Children (chat panel) */}
      {children}

      {/* Control bar */}
      <div className="flex items-center justify-center gap-3 border-t border-white/10 bg-black/60 px-4 py-4 backdrop-blur">
        <IconBtn onClick={() => void toggleMic()} active={micOn} label={micOn ? "Silenciar micrófono" : "Activar micrófono"}>
          <MicIcon off={!micOn} />
        </IconBtn>
        <IconBtn onClick={() => void toggleCam()} active={camOn} label={camOn ? "Apagar cámara" : "Encender cámara"}>
          <CamIcon off={!camOn} />
        </IconBtn>
        {showNext && (
          <IconBtn onClick={() => onNext?.()} label="Siguiente persona" danger>
            <NextIcon />
          </IconBtn>
        )}
        <IconBtn onClick={() => setShowDevices((v) => !v)} label="Dispositivos" active={showDevices}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
        </IconBtn>
        <IconBtn onClick={() => onEnded?.()} danger label="Finalizar llamada">
          <StopIcon />
        </IconBtn>
      </div>

      {/* Device picker */}
      {showDevices && (
        <div className="absolute bottom-24 left-1/2 z-20 w-72 -translate-x-1/2 rounded-xl border border-border bg-surface p-4 shadow-xl">
          <p className="mb-2 text-xs font-semibold uppercase text-text-dim">Cámara</p>
          {devices.filter((d) => d.kind === "videoinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "videoinput")} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2">
              {d.label || `Camera ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          <p className="mb-2 mt-3 text-xs font-semibold uppercase text-text-dim">Micrófono</p>
          {devices.filter((d) => d.kind === "audioinput").map((d) => (
            <button key={d.deviceId} onClick={() => void switchDevice(d.deviceId, "audioinput")} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2">
              {d.label || `Mic ${d.deviceId.slice(0, 6)}`}
            </button>
          ))}
          {devices.length === 0 && <p className="text-sm text-text-dim">No se encontraron dispositivos.</p>}
        </div>
      )}
    </div>
  );
}
