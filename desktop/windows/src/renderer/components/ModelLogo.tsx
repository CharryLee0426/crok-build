// The developer's logo before a model's name in the composer's model picker. Known developers get
// their mark; the rest get a coloured initials badge, and an unknown model gets none.
import type { ReactNode } from "react";
import { developerName, modelDeveloper, type ModelDeveloper } from "@shared/models";
import type { ModelOption } from "@shared/session";

const BADGE_COLORS: Partial<Record<ModelDeveloper, string>> = {
  bytedance: "#325AB4",
  baidu: "#2932E1",
  tencent: "#0052D9",
  xiaomi: "#FF6900",
  stepfun: "#00A6FF",
  liquid: "#1E90FF",
  nous: "#7A5AF8",
  inclusionai: "#00A67E",
  ibm: "#0F62FE",
  upstage: "#7C3AED",
  reka: "#FF5C5C",
  sakana: "#F59E0B",
  writer: "#14B8A6",
};

const BADGE_INITIALS: Partial<Record<ModelDeveloper, string>> = {
  bytedance: "BD",
  baidu: "BD",
  tencent: "TC",
  xiaomi: "XM",
  stepfun: "SF",
  liquid: "L",
  nous: "N",
  inclusionai: "IA",
  ibm: "IBM",
  upstage: "U",
  reka: "R",
  sakana: "S",
  writer: "W",
};

function Mark({ developer, size }: { developer: ModelDeveloper; size: number }) {
  const svg = (children: ReactNode) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>
  );
  switch (developer) {
    case "openai":
      return svg(
        <path fill="var(--c-ink)" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />,
      );
    case "anthropic":
      return svg(
        <path fill="#D97757" d="M17.304 3.541h-3.672l6.696 16.918H24L17.304 3.541Zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541h-.84Zm-.371 10.223 2.293-5.952 2.294 5.952H6.325Z" />,
      );
    case "google":
      return svg(
        <path fill="#4E8DF5" d="M12 1.8c.9 5 4.2 8.3 9.2 9.2-5 .9-8.3 4.2-9.2 9.2-.9-5-4.2-8.3-9.2-9.2 5-.9 8.3-4.2 9.2-9.2Z" />,
      );
    case "deepseek":
      return svg(
        <>
          <path fill="#4D6BFE" d="M3.2 13.1c0-3.7 3.1-6.6 7.1-6.6 3.2 0 5.7 1.5 7 4 .7-.2 1.4-.5 2-.9.2.9.2 1.8-.2 2.6.7.5 1.3 1.2 1.8 2-1.5.5-3 .5-4.4.1-1.4 2.4-4 3.8-7.1 3.8-3.8 0-6.2-1.7-6.2-5Z" />
          <circle cx="8.4" cy="10.8" r="1.1" fill="#fff" />
          <path d="M4.8 14.6c1.6 1 3.5 1.5 5.6 1.5 2.8 0 5.2-.8 7.1-2.3" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".85" />
        </>,
      );
    case "xai":
      return svg(
        <path fill="var(--c-ink)" d="M4 3.8h4.1l4 5.7 4.1-5.7H20l-5.9 8.1L20.4 20h-4.2l-4.2-6-4.3 6H4l6.1-8.3L4 3.8Z" />,
      );
    case "meta":
      return svg(
        <path d="M7.2 7.5c-2.2 0-4 2-4 4.5s1.8 4.5 4 4.5c3.5 0 6.1-9 9.6-9 2.2 0 4 2 4 4.5s-1.8 4.5-4 4.5c-3.5 0-6.1-9-9.6-9Z" fill="none" stroke="#0866FF" strokeWidth="2" strokeLinecap="round" />,
      );
    case "mistral":
      return svg(
        <>
          <rect x="3" y="5" width="4.5" height="4.5" fill="#FFD800" />
          <rect x="9.8" y="5" width="4.4" height="4.5" fill="#FFAF00" />
          <rect x="16.5" y="5" width="4.5" height="4.5" fill="#FF8205" />
          <rect x="3" y="9.5" width="4.5" height="4.5" fill="#FA500F" />
          <rect x="9.8" y="9.5" width="4.4" height="4.5" fill="#E10500" />
          <rect x="16.5" y="9.5" width="4.5" height="4.5" fill="#FA500F" />
          <rect x="3" y="14" width="4.5" height="5" fill="#FA500F" />
          <rect x="16.5" y="14" width="4.5" height="5" fill="#FA500F" />
        </>,
      );
    case "qwen":
      return svg(
        <path fill="#615CED" d="M12 2.5 20.2 7v10L12 21.5 3.8 17V7L12 2.5Zm0 4L7.3 9.3v5.4L12 17.5l4.7-2.8V9.3L12 6.5Zm0 3.1 2.4 1.5v2.8L12 15.4l-2.4-1.5v-2.8L12 9.6Z" />,
      );
    case "moonshot":
      return svg(
        <>
          <path fill="#6366F1" d="M14.8 3.2a8.8 8.8 0 1 0 6 15.1A7.4 7.4 0 0 1 14.8 3.2Z" />
          <path fill="#A5B4FC" d="m18.6 4.2.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z" />
        </>,
      );
    case "zai":
      return svg(
        <path fill="#3859FF" d="M5 4h14v3.4L10 16.2h9V20H5v-3.4L14 8H5V4Z" />,
      );
    case "minimax":
      return svg(
        <>
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#E2167E" />
          <path d="M6 14.5 8.8 9.5l3 6 3.2-8 2.8 7" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>,
      );
    case "microsoft":
      return svg(
        <>
          <rect x="3" y="3" width="8" height="8" fill="#F25022" />
          <rect x="13" y="3" width="8" height="8" fill="#7FBA00" />
          <rect x="3" y="13" width="8" height="8" fill="#00A4EF" />
          <rect x="13" y="13" width="8" height="8" fill="#FFB900" />
        </>,
      );
    case "amazon":
      return svg(
        <>
          <path fill="#FF9900" d="M10.3 9.2c0-2.1 1.6-3.4 3.8-3.4 2 0 3.4 1 3.4 3.1v4.3c0 .7.4 1.4.9 1.9h-2.2c-.3-.4-.5-.8-.5-1.2-.8.9-1.9 1.4-3.2 1.4-2 0-3.4-1.1-3.4-2.9 0-2 1.6-2.9 4.1-3.2l2-.3v-.5c0-.9-.6-1.5-1.6-1.5-1 0-1.7.5-1.9 1.4l-1.4-.1Zm5.9 3.1-1.7.3c-1.5.2-2.3.7-2.3 1.7 0 .9.7 1.4 1.7 1.4 1.3 0 2.3-.8 2.3-2v-1.4Z" />
          <path fill="#FF9900" d="M4.5 17.2c3.8 2.7 10.4 3.1 14.8.6.4-.2.1-.7-.3-.5-3.7 1.7-9.7 1.8-13.9-.4-.4-.2-.9.1-.6.3Z" />
          <path fill="#FF9900" d="m18.9 16.4 2.1-.4-.4 2.1c-.1.3-.5.3-.5 0l-.2-1-.9.4c-.3.1-.4-.2-.1-.4Z" />
        </>,
      );
    case "nvidia":
      return svg(
        <>
          <path d="M2.5 12.2c2.8-4.2 7.6-5.8 12.1-3.8 2.2 1 4.2 2.6 6.1 4.9-1.8 2.5-4 4.2-6.6 5-4.1 1.3-8.5-.2-11.6-4.6" fill="none" stroke="#76B900" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12.8" cy="11.8" r="2.4" fill="none" stroke="#76B900" strokeWidth="1.8" />
        </>,
      );
    case "cohere":
      return svg(
        <>
          <circle cx="9" cy="12" r="5.2" fill="none" stroke="#4C8C7A" strokeWidth="2.2" />
          <circle cx="15" cy="12" r="5.2" fill="none" stroke="#4C8C7A" strokeWidth="2.2" opacity=".8" />
        </>,
      );
    case "perplexity":
      return svg(
        <path fill="#20808D" d="M12 2 4 6v9l8 4 8-4V6l-8-4Zm0 2.3 5.7 2.9L12 10 6.3 7.2 12 4.3ZM6 8.8l5 2.5v7.4l-5-2.5V8.8Zm7 9.9v-7.4l5-2.5v7.4l-5 2.5Z" />,
      );
    case "openrouter":
      return svg(
        <path d="M4 8h7l4 8h5m0 0-2.5-2.5M20 16l-2.5 2.5M4 16h7l4-8h5m0 0-2.5-2.5M20 8l-2.5 2.5" fill="none" stroke="#6467F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
      );
    default: {
      const label = BADGE_INITIALS[developer] ?? developerName(developer).slice(0, 2).toUpperCase();
      const color = BADGE_COLORS[developer] ?? "#8B8B8B";
      return svg(
        <>
          <rect x="2" y="2" width="20" height="20" rx="5" fill={color} />
          <text x="12" y="16.4" textAnchor="middle" fontSize={label.length > 2 ? 6.5 : label.length === 2 ? 8.5 : 11} fontWeight="700" fontFamily="system-ui, sans-serif" fill="#fff">{label}</text>
        </>,
      );
    }
  }
}

export function ModelLogo({ model, size = 16 }: { model: Pick<ModelOption, "id" | "name">; size?: number }) {
  const developer = modelDeveloper(model);
  if (!developer) return null;
  return (
    <span
      className="flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      title={developerName(developer)}
      data-testid="model-logo"
      data-provider={developer}
      aria-hidden="true"
    >
      <Mark developer={developer} size={size} />
    </span>
  );
}
