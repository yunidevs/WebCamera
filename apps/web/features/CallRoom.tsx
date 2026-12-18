"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";

interface Props {
  sessionId: string;
  tokenEndpoint: string; // e.g. /calls/:id/token or /private-sessions/:id/token
  onEnded?: () => void;
  onReport?: () => void;
}

export function CallRoom({ sessionId, tokenEndpoint, onEnded, onReport }: Props) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const r = new Room({ adaptiveStream: true, dynacast: true });

    async function start() {
      try {
        const creds = await api.post<{ token: string; url: string }>(tokenEndpoint);
        await r.connect(creds.url, creds.token);
        await r.localParticipant.setCameraEnabled(true);
        await r.localParticipant.setMicrophoneEnabled(true);
        if (cancelled) { await r.disconnect(); return; }
        setRoom(r);
        setConnected(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to join call");
      }
    }
    void start();
    return () => { cancelled = true; void r.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (!room) return;

    const attachLocal = () => {
      const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const track = pub?.track as Track | undefined;
      if (track && localVideoRef.current) {
        track.attach(localVideoRef.current);
      }
    };
    attachLocal();

    const onTrackSubscribed = (track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
      if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
        track.attach(remoteVideoRef.current);
      }
      void participant;
    };
    const onTrackUnsubscribed = (track: RemoteTrack) => track.detach();
    const onDisconnected = () => { setConnected(false); onEnded?.(); };

    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.on(RoomEvent.Disconnected, onDisconnected);
    room.on(RoomEvent.LocalTrackPublished, attachLocal);

    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => {
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.LocalTrackPublished, attachLocal);
      clearInterval(timer);
    };
  }, [room, onEnded]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    const next = !micOn;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicOn(next);
  }, [room, micOn]);

  const toggleCam = useCallback(async () => {
    if (!room) return;
    const next = !camOn;
    await room.localParticipant.setCameraEnabled(next);
    setCamOn(next);
  }, [room, camOn]);

  const endCall = useCallback(async () => {
    await room?.disconnect();
    onEnded?.();
  }, [room, onEnded]);

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <p className="text-danger">{error}</p>
        <Button onClick={() => onEnded?.()}>Go back</Button>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col bg-black">
      <div className="absolute left-4 top-4 z-10 rounded-lg bg-black/60 px-3 py-1.5 text-sm text-white">
        {connected ? `${mm}:${ss}` : "Connecting…"}
      </div>
      {onReport && (
        <button
          onClick={onReport}
          className="absolute right-4 top-4 z-10 rounded-lg bg-black/60 px-3 py-1.5 text-sm text-red-300 hover:bg-black/80"
        >
          Report
        </button>
      )}
      <div className="grid flex-1 grid-cols-1 gap-2 p-2 md:grid-cols-2">
        <div className="relative overflow-hidden rounded-xl bg-surface-2">
          <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Remote</span>
        </div>
        <div className="relative overflow-hidden rounded-xl bg-surface-2">
          <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">You</span>
        </div>
      </div>
      <div className="flex items-center justify-center gap-3 pb-4">
        <Button variant={micOn ? "secondary" : "danger"} onClick={() => void toggleMic()}>
          {micOn ? "Mic on" : "Mic off"}
        </Button>
        <Button variant={camOn ? "secondary" : "danger"} onClick={() => void toggleCam()}>
          {camOn ? "Cam on" : "Cam off"}
        </Button>
        <Button variant="danger" onClick={() => void endCall()}>End call</Button>
      </div>
    </div>
  );
}
