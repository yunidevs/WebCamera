"use client";

const KEY_ID = "callPartnerId";
const KEY_NAME = "callPartnerName";
const KEY_AVATAR = "callPartnerAvatar";
const KEY_GENDER = "callPartnerGender";

export function setCallPartner(id: string, name?: string, details?: { avatarUrl?: string | null; gender?: string | null }) {
  sessionStorage.setItem(KEY_ID, id);
  if (name) sessionStorage.setItem(KEY_NAME, name);
  if (details?.avatarUrl) sessionStorage.setItem(KEY_AVATAR, details.avatarUrl);
  else sessionStorage.removeItem(KEY_AVATAR);
  if (details?.gender) sessionStorage.setItem(KEY_GENDER, details.gender);
  else sessionStorage.removeItem(KEY_GENDER);
}

export function getCallPartner(): { id: string | null; name: string | null; avatarUrl: string | null; gender: string | null } {
  return {
    id: sessionStorage.getItem(KEY_ID),
    name: sessionStorage.getItem(KEY_NAME),
    avatarUrl: sessionStorage.getItem(KEY_AVATAR),
    gender: sessionStorage.getItem(KEY_GENDER),
  };
}
