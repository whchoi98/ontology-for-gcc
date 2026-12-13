'use client';

// The customer's logo in the sidebar header. The file is the official
// GS Caltex logo on its own white ground, so it sits in a white tile.

export function CompanyLogo() {
  return (
    <span
      title="GS Caltex"
      className="shrink-0 h-7 px-1.5 rounded-md bg-white flex items-center justify-center overflow-hidden"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logos/gs-caltex.png"
        alt="GS Caltex"
        className="max-h-5 w-auto object-contain"
      />
    </span>
  );
}
