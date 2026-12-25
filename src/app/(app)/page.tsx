import { redirect } from "next/navigation";

import { createAuthService } from "@/features/auth/server/app-auth-service";
import { App } from "@/features/pp/components/App";
import { context, loadApp } from "@/features/pp/server/core";

export default async function HomePage() {
  if (!(await createAuthService().getSession())) redirect("/login");

  return <App initial={await loadApp(await context())} />;
}
