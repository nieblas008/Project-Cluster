import { Component, type ReactNode } from "react";
import { t } from "../lib/i18n.ts";
import { disconnect } from "../office/connection.ts";
import { Button, Page } from "./kit.tsx";

/** When a screen breaks, says so and offers a way back, instead of leaving an empty page. */
export class Crash extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override componentDidCatch(error: unknown) {
    console.error(error);
    disconnect();
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <Page narrow>
        <div className="stack">
          <h1>{t("crash.title")}</h1>
          <p>{t("crash.text")}</p>
          <Button look="main" onClick={() => location.reload()}>
            {t("crash.do")}
          </Button>
        </div>
      </Page>
    );
  }
}
