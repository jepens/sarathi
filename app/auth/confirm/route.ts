import { type EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolvePublicOrigin } from "@/lib/utils/public-url";
import { confirmRedirectPath } from "@/lib/auth/confirm-redirect";

// Email-link callback. The Supabase Auth email templates point here with a
// token hash (supabase/templates/*.html):
//   Invite user:    {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite
//   Reset Password: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery
// On success the SSR client sets the session cookie and we redirect onward.
// `invite` and `recovery` always land on /auth/set-password (the user must
// choose a password); any other type goes to its `next` path.
//
// Two things this route must get right behind the Easypanel/Traefik proxy:
//   - The redirect host: `request.url` is the INTERNAL address (localhost:80),
//     so we resolve the public origin from env / X-Forwarded-Host instead — else
//     the confirm link bounces the user to localhost.
//   - `next` may be a full URL. We only trust its same-origin PATH
//     (open-redirect guard, lib/auth/confirm-redirect.ts), defaulting to
//     /dashboard.

export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url);
    const token_hash = searchParams.get("token_hash");
    const type = searchParams.get("type") as EmailOtpType | null;

    const origin = resolvePublicOrigin(request.headers) || new URL(request.url).origin;
    const next = confirmRedirectPath(type, searchParams.get("next"));

    if (token_hash && type) {
        const supabase = await createClient();
        const { error } = await supabase.auth.verifyOtp({ type, token_hash });
        if (!error) {
            return NextResponse.redirect(`${origin}${next}`);
        }
    }

    return NextResponse.redirect(`${origin}/login?error=confirm`);
}
