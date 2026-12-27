import { lazy, Suspense } from "react";
import { usePath } from "./lib/router.ts";
import { Landing } from "./ui/Landing.tsx";
import { AuthPage, InvitePage, NewOfficePage, NotFound, OfficesPage, Waiting } from "./ui/pages.tsx";

// The office brings the audio and video library, which nobody needs before entering.
const OfficePage = lazy(() => import("./ui/OfficePage.tsx"));

export function App() {
  const [first = "", second = "", ...rest] = usePath().split("/").filter(Boolean);
  if (rest.length) return <NotFound />;
  if (first === "i" && second) return <InvitePage key={second} token={second} />;
  if (second) return <NotFound />;
  switch (first) {
    case "":
      return <Landing />;
    case "entrar":
      return <AuthPage />;
    case "nueva":
      return <NewOfficePage />;
    case "oficinas":
      return <OfficesPage />;
    default:
      return (
        <Suspense fallback={<Waiting />}>
          <OfficePage key={first} slug={first} />
        </Suspense>
      );
  }
}
