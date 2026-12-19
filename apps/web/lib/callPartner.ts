"use client";

const KEY_ID = "callPartnerId";
const KEY_NAME = "callPartnerName";

export function setCallPartner(id: string, name?: string) {
  sessionStorage.setItem(KEY_ID, id);
  if (name) sessionStorage.setItem(KEY_NAME, name);
}

export function getCallPartner(): { id: string | null; name: string | null } {
  return {
    id: sessionStorage.getItem(KEY_ID),
    name: sessionStorage.getItem(KEY_NAME),
  };
}
