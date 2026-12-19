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
import { Avatar } from "@/components/Avatar";
import { Mic, MicOff, Video, VideoOff, PhoneOff, Users, Copy, Crown, LogOut } from "lucide-react";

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
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-surface ring-1 transition ${speaking ? "ring-2 ring-primary-light" : "ring-white/10"}`}>
      {camOn ? (
        <video ref={videoRef} autoPlay playsInline muted={isLocal} className="aspect-video w-full object-cover" />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center bg-gradient-to-br from-primary/30 to-accent/20">
          <Avatar src={avatarUrl} name={name} className="h-16 w-16 rounded-full" />
        </div>
      )}
      {!isLocal && <audio ref={audioRef} autoPlay />}
      <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 py-2">
        <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
          {isCreator && <Crown size={11} className="text-amber-400" />}
          {name}{isLocal ? " (You)" : ""}
          {micOn ? <Mic size={11} className="text-emerald-400" /> : <MicOff size={11} className="text-red-400" />}
          {camOn ? <Video size={11} className="text-emerald-400" /> : <VideoOff size={11} className="text-red-400" />}
        </span>
        {onKick && (
          <button onClick={onKick} className="rounded-full bg-black/50 p-1.5 text-red-300 hover:bg-red-500/30" title="Kick">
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
  const endedRef = useRef(false);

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
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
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
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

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
  const gridCols = total <= 2 ? "grid-cols-1 sm:grid-cols-2" : total <= 4 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3";
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  if (state === "ended" || state === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
        <p className="text-xl font-semibold">{state === "ended" ? "Room ended" : "Connection error"}</p>
        <button onClick={onEnded} className="rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-white">Back to rooms</button>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col bg-black">
      {/* top bar */}
      <div className="flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-lg bg-black/50 px-3 py-1.5 text-sm text-white"><Users size={14} /> {total}/8</span>
          {state === "connected" && <span className="rounded-lg bg-black/50 px-3 py-1.5 font-mono text-sm text-white">{mm}:{ss}</span>}
          {state === "reconnecting" && <span className="rounded-lg bg-amber-500/30 px-3 py-1.5 text-xs text-amber-300">Reconnecting…</span>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={copyInvite} className="flex items-center gap-1.5 rounded-lg bg-black/50 px-3 py-1.5 text-xs text-white hover:bg-black/70">
            <Copy size={13} /> {copied ? "Copied!" : "Invite"}
          </button>
          <button onClick={() => setShowParticipants((v) => !v)} className="rounded-lg bg-black/50 px-3 py-1.5 text-xs text-white hover:bg-black/70">Participants</button>
        </div>
      </div>

      {/* grid */}
      <div className={`grid flex-1 gap-2 overflow-y-auto p-2 ${gridCols}`}>
        {/* local tile */}
        <div className="relative">
          <Tile
            name="You"
            isLocal
            micOn={local.micOn}
            camOn={local.camOn}
            videoRef={(el) => {
              localVideoEl.current = el;
              const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
              if (el && track) track.attach(el);
            }}
          />
        </div>
        {remotes.map((r) => (
          <div key={r.sid} className="relative">
            <Tile
              name={r.name}
              avatarUrl={r.avatarUrl}
              micOn={r.micOn}
              camOn={r.camOn}
              speaking={r.speaking}
              isCreator={r.name === "You" ? isCreator : undefined}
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
        ))}
      </div>

      {/* participants panel */}
      {showParticipants && (
        <div className="absolute right-4 top-16 z-20 w-64 rounded-xl border border-border bg-surface p-3 shadow-xl">
          <p className="mb-2 text-xs font-semibold uppercase text-text-dim">Participants ({total})</p>
          <p className="flex items-center gap-2 py-1 text-sm"><span className="h-2 w-2 rounded-full bg-emerald-400" /> You {isCreator && <Crown size={11} className="text-amber-400" />}</p>
          {remotes.map((r) => (
            <p key={r.sid} className="flex items-center justify-between py-1 text-sm">
              <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-400" /> {r.name}</span>
              {isCreator && <button onClick={() => void kick(r.userId)} className="text-xs text-danger hover:underline">Kick</button>}
            </p>
          ))}
        </div>
      )}

      {/* controls */}
      <div className="flex items-center justify-center gap-3 border-t border-white/10 bg-black/70 px-4 py-4 backdrop-blur">
        <button onClick={() => void toggle("mic")} className={`flex h-12 w-12 items-center justify-center rounded-full border transition active:scale-95 ${local.micOn ? "border-white/20 bg-white/10 text-white" : "border-red-500/50 bg-red-500/20 text-red-300"}`} title={local.micOn ? "Mute" : "Unmute"}>
          {local.micOn ? <Mic size={18} /> : <MicOff size={18} />}
        </button>
        <button onClick={() => void toggle("cam")} className={`flex h-12 w-12 items-center justify-center rounded-full border transition active:scale-95 ${local.camOn ? "border-white/20 bg-white/10 text-white" : "border-red-500/50 bg-red-500/20 text-red-300"}`} title={local.camOn ? "Camera off" : "Camera on"}>
          {local.camOn ? <Video size={18} /> : <VideoOff size={18} />}
        </button>
        {isCreator && (
          <button onClick={() => void leave(true)} className="flex h-12 items-center gap-2 rounded-full border border-red-500/50 bg-red-500/20 px-4 text-sm text-red-300 hover:bg-red-500/30" title="End room for everyone">
            End room
          </button>
        )}
        <button onClick={() => void leave(false)} className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500 text-white transition hover:bg-red-600 active:scale-95" title="Leave">
          <PhoneOff size={18} />
        </button>
      </div>
    </div>
  );
}
