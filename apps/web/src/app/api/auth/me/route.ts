import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ user: null, workspace: null }, { status: 401 });
  }
  return NextResponse.json(auth);
}
