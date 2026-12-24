import { useId } from "react";

interface ClipperLogoProps {
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 26, text: "text-[16.5px]" },
  md: { box: 32, text: "text-[18.5px]" },
  lg: { box: 40, text: "text-[22px]" },
};

export function ClipperLogo({
  size = "sm",
  showWordmark = true,
  className = "",
}: ClipperLogoProps) {
  const uid = useId().replace(/:/g, "");
  const cfg = SIZE_MAP[size];

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={cfg.box}
        height={cfg.box}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 transition-transform duration-300 group-hover:scale-105"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${uid}-bg`} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#17171E" />
            <stop offset="100%" stopColor="#09090B" />
          </linearGradient>
          <linearGradient id={`${uid}-rim`} x1="2" y1="2" x2="62" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#53FC18" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.65" />
          </linearGradient>
          <radialGradient id={`${uid}-gv`} cx="48" cy="16" r="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-gg`} cx="24" cy="48" r="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#53FC18" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#53FC18" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-blade`} x1="28" y1="21" x2="49" y2="43" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7CFF4E" />
            <stop offset="100%" stopColor="#53FC18" />
          </linearGradient>
          <linearGradient id={`${uid}-spark`} x1="44" y1="9" x2="55" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DDD6FE" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
          <clipPath id={`${uid}-tile`}>
            <rect x="2" y="2" width="60" height="60" rx="15" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${uid}-tile)`}>
          <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${uid}-bg)`} />
          <rect x="2" y="2" width="60" height="60" fill={`url(#${uid}-gv)`} />
          <rect x="2" y="2" width="60" height="60" fill={`url(#${uid}-gg)`} />
        </g>
        <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" stroke={`url(#${uid}-rim)`} strokeWidth="1.5" />
        <path
          d="M40.5 17H27.5C20.6 17 15 22.6 15 29.5V34.5C15 41.4 20.6 47 27.5 47H40.5"
          stroke="#FAFAFA"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M30 24.5C30 23.25 31.38 22.5 32.43 23.17L45.4 30.77C46.45 31.39 46.45 32.91 45.4 33.53L32.43 41.13C31.38 41.75 30 41 30 39.75V24.5Z"
          fill={`url(#${uid}-blade)`}
        />
        <path
          d="M49.5 10L51 13.7L54.7 15.2L51 16.7L49.5 20.4L48 16.7L44.3 15.2L48 13.7L49.5 10Z"
          fill={`url(#${uid}-spark)`}
        />
      </svg>

      {showWordmark && (
        <span className={`font-display font-semibold tracking-tight text-white ${cfg.text}`}>
          clipper<span className="text-[#53FC18]">ai</span>
        </span>
      )}
    </span>
  );
}
