const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export const AVATAR_PRESETS = {
  male: "/avatars/avatar-male.svg",
  female: "/avatars/avatar-female.svg",
  default: "/avatars/avatar-default.svg",
} as const;

export type AvatarPreset = keyof typeof AVATAR_PRESETS;

/** Resolves a stored avatarUrl (absolute URL, /uploads/..., /avatars/...) to a displayable src. */
export function avatarSrc(url?: string | null): string {
  if (!url) return AVATAR_PRESETS.default;
  if (url.startsWith("http")) return url;
  if (url.startsWith("/uploads/")) return `${API_URL}${url}`;
  return url;
}

export function Avatar({
  src,
  name,
  gender,
  className = "",
  eager = false,
}: {
  src?: string | null;
  name?: string | null;
  gender?: string | null;
  className?: string;
  /** Set true for above-the-fold images (hero, profile header). */
  eager?: boolean;
}) {
  const fallback = gender === "MALE"
    ? AVATAR_PRESETS.male
    : gender === "FEMALE"
      ? AVATAR_PRESETS.female
      : AVATAR_PRESETS.default;
  const resolved = src ? avatarSrc(src) : fallback;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={name ?? "Avatar"}
      className={`object-cover ${className}`}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={(e) => {
        const img = e.currentTarget;
        if (img.src !== new URL(fallback, document.baseURI).href) img.src = fallback;
      }}
    />
  );
}
