import { NextResponse } from "next/server";
import { createServerProfileDeps } from "@/features/profile/services/profile-server";
import { getMyFullProfile } from "@/features/profile/services/profile-service";

export async function GET() {
  try {
    const deps = await createServerProfileDeps();
    if (!deps) {
      return NextResponse.json(
        { error: "Debes iniciar sesión para acceder a tu perfil." },
        { status: 401 },
      );
    }

    const result = await getMyFullProfile(deps);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    return NextResponse.json({ profile: result.data });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("deleted")) {
      return NextResponse.json({ error: "Account unavailable" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load user profile" }, { status: 500 });
  }
}
