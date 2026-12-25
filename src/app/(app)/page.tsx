import { redirect } from "next/navigation";

import { createAuthService } from "@/features/auth/server/app-auth-service";
import { App } from "@/features/pp/components/App";
import { context, loadApp, loadTeam } from "@/features/pp/server/core";

export default async function HomePage() {
  if (!(await createAuthService().getSession())) redirect("/login");

  // A manager's team comes with the page, so opening the app loads once, not twice.
  const ctx = await context();
  const [data, team] = await Promise.all([
    loadApp(ctx),
    ctx.canEdit ? loadTeam(ctx) : Promise.resolve(null)
  ]);

  return <App initial={data} initialTeam={team} />;
}
