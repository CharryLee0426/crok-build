import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { DOCS_BASE, docsLang, docsRedirect } from "@/lib/docs/manifest";
import { isLang, LANG_COOKIE, parseAcceptLanguage, pickLang } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import { DOCS_LANG_HEADER } from "@/lib/lang-header";

/** The visitor's language for an address that names none: the footer choice (cookie), else Accept-Language. */
function preferredLang(request: NextRequest): Lang {
  const cookie = request.cookies.get(LANG_COOKIE)?.value;
  if (isLang(cookie)) return cookie;
  return pickLang(parseAcceptLanguage(request.headers.get("accept-language")));
}

/**
 * The online docs' addresses: `/docs` and `/docs/<guide>` go to the visitor's language, other spellings
 * (`/docs/zh-cn/…`, `…/03-keyboard-shortcuts.md`, `…/README`) to the canonical address. A docs page's language is the
 * one in its address, passed to the root layout in a request header (which a visitor cannot set themselves).
 */
export function docsProxy(request: NextRequest): NextResponse | undefined {
  const { pathname } = request.nextUrl;
  const isDocs = pathname === DOCS_BASE || pathname.startsWith(`${DOCS_BASE}/`);
  if (!isDocs) {
    if (!request.headers.has(DOCS_LANG_HEADER)) return undefined;
    const headers = new Headers(request.headers);
    headers.delete(DOCS_LANG_HEADER);
    return NextResponse.next({ request: { headers } });
  }
  const target = docsRedirect(pathname, preferredLang(request));
  if (target) {
    const url = request.nextUrl.clone();
    url.pathname = target;
    // Addresses without a language depend on the visitor, so they are not cached as permanent.
    const named = docsLang(pathname.slice(DOCS_BASE.length).split("/").filter(Boolean)[0]) !== null;
    const response = NextResponse.redirect(url, named ? 308 : 307);
    if (!named) response.headers.set("Vary", "Accept-Language, Cookie");
    return response;
  }
  const headers = new Headers(request.headers);
  const lang = docsLang(pathname.slice(DOCS_BASE.length).split("/").filter(Boolean)[0]);
  if (lang) headers.set(DOCS_LANG_HEADER, lang);
  else headers.delete(DOCS_LANG_HEADER);
  return NextResponse.next({ request: { headers } });
}

/**
 * Clerk on every page and API route. Pages that need a signed-in person call `auth.protect()` themselves (a session,
 * Devices, the device approval page); the landing page and the docs render for everyone.
 */
export default clerkMiddleware((_auth, request) => docsProxy(request), { signInUrl: "/sign-in", signUpUrl: "/sign-up" });

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
