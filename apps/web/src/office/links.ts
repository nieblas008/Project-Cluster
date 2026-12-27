import { api } from "../lib/api.ts";
import { t } from "../lib/i18n.ts";
import { toast, useOffice } from "./store.ts";

/** The browser can refuse to copy. The link still shows, so that it can be copied by hand. */
export async function copy(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    toast(t("copied"));
  } catch {
    toast(link, { ms: 30_000 });
  }
}

/** A link that brings somebody straight to a room or desk. */
export async function copyRoomLink(areaId: string) {
  const slug = useOffice.getState().entry?.workspace.slug ?? "";
  let link: string;
  try {
    link = `${location.origin}/i/${(await api.invite(slug, "meeting", { areaId })).token}`;
  } catch {
    return toast(t("error.server"));
  }
  await copy(link);
}
