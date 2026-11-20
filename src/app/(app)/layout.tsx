import { AppProviders } from "@/components/app-shell";
import { requireViewer } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireViewer();
  return <AppProviders>{children}</AppProviders>;
}
