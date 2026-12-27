import { useEffect, useState } from "react";
import { useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { listDevices, useMedia } from "../office/media.ts";
import { ErrorNote } from "./kit.tsx";

/** Browsers only say the names of the devices after somebody allows them, so the list loads again when that happens. */
export function DeviceChoice({ speaker = false }: { speaker?: boolean }) {
  const t = useT();
  const { micId, camId, speakerId } = usePrefs();
  const { mic, cam } = useMedia();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening a device is what reveals the names.
  useEffect(() => {
    const load = () => void listDevices().then(setDevices);
    load();
    navigator.mediaDevices?.addEventListener("devicechange", load);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", load);
  }, [mic, cam]);

  const list = (kind: MediaDeviceKind, label: string, value: string, pick: (id: string) => void) => {
    const options = devices.filter((d) => d.kind === kind && d.deviceId && d.label && d.deviceId !== "default");
    if (!options.length) return null;
    return (
      <div className="field">
        <label htmlFor={kind}>{label}</label>
        <select id={kind} value={options.some((d) => d.deviceId === value) ? value : ""} onChange={(e) => pick(e.target.value)}>
          <option value="">{t("device.default")}</option>
          {options.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>
      </div>
    );
  };
  const named = devices.some((d) => d.label);
  // Safari and Firefox on phones do not let a page choose the speaker.
  const canPickSpeaker = speaker && "setSinkId" in HTMLMediaElement.prototype;
  return (
    <>
      {list("audioinput", t("device.mic"), micId, (id) => setPrefs({ micId: id }))}
      {list("videoinput", t("device.cam"), camId, (id) => setPrefs({ camId: id }))}
      {canPickSpeaker && list("audiooutput", t("device.speaker"), speakerId, (id) => setPrefs({ speakerId: id }))}
      {!named && <p className="hint">{t("device.names")}</p>}
    </>
  );
}

export function MediaProblem() {
  const t = useT();
  const error = useMedia((s) => s.error);
  return error ? <ErrorNote>{t(`media.${error}`)}</ErrorNote> : null;
}
