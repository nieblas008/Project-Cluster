import { AccessToken, RoomServiceClient, TrackSource, type WebhookEvent, WebhookReceiver } from "livekit-server-sdk";
import type { Config } from "./config.ts";

/** The part of LiveKit the office needs. Tests replace it with a fake. */
export interface Media {
  readonly url: string;
  /** `publish` is false for those who may only listen. */
  token(room: string, identity: string, name: string, publish?: boolean): Promise<string>;
  /** Takes somebody out of a call they may no longer hear. */
  remove(room: string, identity: string): Promise<void>;
  muteMic(room: string, identity: string): Promise<void>;
  close(room: string): Promise<void>;
  readWebhook(body: string, authorization: string | undefined): Promise<WebhookEvent>;
}

export function createMedia(config: Config): Media | null {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = config;
  if (!url || !key || !secret) return null;
  const rooms = new RoomServiceClient((config.LIVEKIT_INTERNAL_URL || url).replace(/^ws/, "http"), key, secret);
  const receiver = new WebhookReceiver(key, secret);
  // Somebody who already left, or a room nobody opened, is what we wanted anyway.
  const ignoreMissing = (error: unknown) => {
    if (!/not.?found|does not exist/i.test(String(error))) console.error("[livekit]", String(error));
  };
  return {
    url,
    async token(room, identity, name, publish = true) {
      const token = new AccessToken(key, secret, { identity, name, ttl: "2m" });
      token.addGrant({ room, roomJoin: true, canPublish: publish, canSubscribe: true, canPublishData: false });
      return token.toJwt();
    },
    remove: (room, identity) => rooms.removeParticipant(room, identity).then(() => {}, ignoreMissing),
    async muteMic(room, identity) {
      try {
        const person = await rooms.getParticipant(room, identity);
        const mic = person.tracks.find((t) => t.source === TrackSource.MICROPHONE);
        if (mic) await rooms.mutePublishedTrack(room, identity, mic.sid, true);
      } catch (error) {
        ignoreMissing(error);
      }
    },
    close: (room) => rooms.deleteRoom(room).then(() => {}, ignoreMissing),
    readWebhook: (body, authorization) => receiver.receive(body, authorization),
  };
}
