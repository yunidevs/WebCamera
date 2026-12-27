"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Loader2, SendHorizonal } from "lucide-react";
import { SOCKET_EVENTS } from "@promeethub/shared";
import { useSocket } from "@/lib/socket";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/components/Avatar";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4200";

interface ChatMessage {
  userId: string;
  displayName?: string;
  avatarUrl?: string | null;
  gender?: string | null;
  text: string;
  imageUrl?: string | null;
  at: string;
}

const MAX_IMAGE_EDGE = 1600;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** Downscale large photos before upload so sending an image never competes
 *  with the call's WebRTC bandwidth for a multi-MB payload. */
async function fileToUploadBlob(file: File): Promise<Blob> {
  if (file.size <= 1024 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale >= 1) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.82)
  );
  return blob ?? file;
}

function resolveUpload(url: string): string {
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}

export function ChatBox({
  sessionId,
  privateSessionId,
  onClose,
}: {
  sessionId?: string;
  privateSessionId?: string;
  onClose?: () => void;
}) {
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const { t } = useT();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const room = sessionId ? `session:${sessionId}` : privateSessionId ? `psession:${privateSessionId}` : null;

  useEffect(() => {
    if (!socket || !room) return;
    const handler = (msg: ChatMessage & { sessionId?: string | null; privateSessionId?: string | null }) => {
      if (sessionId && msg.sessionId !== sessionId) return;
      if (privateSessionId && msg.privateSessionId !== privateSessionId) return;
      setMessages((m) => [...m.slice(-100), msg]);
    };
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, handler);
    return () => { socket.off(SOCKET_EVENTS.CHAT_MESSAGE, handler); };
  }, [socket, sessionId, privateSessionId, room]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function send() {
    if (!socket || !text.trim() || !room) return;
    socket.emit(SOCKET_EVENTS.CHAT_MESSAGE, { sessionId, privateSessionId, text: text.trim() });
    setText("");
  }

  async function sendImage(file: File) {
    if (!socket || !room || uploading) return;
    if (!file.type.startsWith("image/")) return;
    setUploading(true);
    try {
      const blob = await fileToUploadBlob(file);
      if (blob.size > MAX_UPLOAD_BYTES) return;
      const fd = new FormData();
      fd.append("image", blob, file.name || "image.jpg");
      const { imageUrl } = await api.upload<{ imageUrl: string }>("/chat/image", fd);
      socket.emit(SOCKET_EVENTS.CHAT_MESSAGE, { sessionId, privateSessionId, imageUrl });
    } catch (error) {
      console.error("[chat] image upload failed:", error);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
      {onClose && (
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <button
            onClick={onClose}
            aria-label={t("chat.back")}
            className="focus-ring flex h-9 w-9 items-center justify-center rounded-full text-text-dim transition hover:bg-surface-2 hover:text-text"
          >
            <ArrowLeft size={18} />
          </button>
          <span className="text-sm font-semibold text-text">{t("chat.title")}</span>
        </div>
      )}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-sm">
        {messages.length === 0 && (
          <p className="py-6 text-center text-sm text-text-faint">{t("chat.empty")}</p>
        )}
        {messages.map((m, i) => {
          const mine = m.userId === user?.id;
          return (
            <div key={i} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
              {!mine && <Avatar src={m.avatarUrl} name={m.displayName} gender={m.gender} className="h-7 w-7 shrink-0 rounded-full" />}
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                  mine
                    ? "rounded-br-md bg-primary text-white"
                    : "rounded-bl-md bg-surface-2 text-text"
                }`}
              >
                {!mine && (
                  <span className="mb-0.5 block text-[11px] font-semibold text-primary-light">
                    {m.displayName ?? t("common.user")}
                  </span>
                )}
                {m.imageUrl && (
                  <a href={resolveUpload(m.imageUrl)} target="_blank" rel="noopener noreferrer" className="mb-1 block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={resolveUpload(m.imageUrl)}
                      alt={t("chat.sendImage")}
                      loading="lazy"
                      className="max-h-52 w-auto max-w-full rounded-xl object-cover"
                    />
                  </a>
                )}
                {m.text}
              </div>
              {mine && <Avatar src={user?.avatarUrl} name={user?.displayName} gender={user?.gender} className="h-7 w-7 shrink-0 rounded-full" />}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="flex items-center gap-2 border-t border-border p-2.5">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void sendImage(file);
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          aria-label={t("chat.sendImage")}
          title={t("chat.sendImage")}
          className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-dim transition hover:bg-surface-2 hover:text-text disabled:opacity-40"
        >
          {uploading ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={t("chat.messagePlaceholder")}
          className="focus-ring h-11 flex-1 rounded-full border border-border bg-surface-2 px-4 text-sm text-text transition-colors placeholder:text-text-faint focus:border-primary-light/60"
        />
        <button
          onClick={send}
          disabled={!text.trim()}
          aria-label={t("chat.send")}
          className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition hover:bg-primary-strong active:scale-95 disabled:opacity-40"
        >
          <SendHorizonal size={17} />
        </button>
      </div>
    </div>
  );
}
