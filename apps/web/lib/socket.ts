"use client";

import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { SOCKET_EVENTS } from "@promeethub/shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(API_URL, { withCredentials: true, transports: ["websocket", "polling"] });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export function useSocket(): Socket {
  const s = useRef<Socket | null>(null);
  useEffect(() => {
    s.current = getSocket();
    return () => {
      // keep singleton alive across route changes
    };
  }, []);
  return s.current ?? getSocket();
}

export { SOCKET_EVENTS };
