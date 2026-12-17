import { NextResponse } from "next/server";
import { createServerDashboardDeps } from "@/features/dashboard/services/dashboard-server";
import { getMyDashboardData } from "@/features/dashboard/services/dashboard-service";

export async function GET() {
  try {
    const deps = await createServerDashboardDeps();
    if (!deps) {
      return NextResponse.json(
        { error: "Debes iniciar sesión para acceder al dashboard." },
        { status: 401 },
      );
    }

    const result = await getMyDashboardData(deps);
    if (!result.ok) {
      const status = result.error.includes("iniciar sesión") ? 401 : 500;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json({ dashboard: result.data });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("deleted")) {
      return NextResponse.json({ error: "Account unavailable" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load dashboard" }, { status: 500 });
  }
}
