// A chart the API rendered (matplotlib PNG, base64). The image has its own
// white ground, so it sits in a white plate inside the card; while the run
// is in flight the plate's place is held so the page doesn't jump.

type Props = { base64Png?: string; alt?: string; loading?: boolean };

export default function ChartImage({ base64Png, alt = '차트', loading }: Props) {
  if (base64Png) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- data URL, nothing for next/image to optimise
      <img
        src={`data:image/png;base64,${base64Png}`}
        alt={alt}
        className="max-w-full rounded-lg border border-ink-700 bg-white p-2"
      />
    );
  }
  return (
    <div className="flex h-72 items-center justify-center gap-2 rounded-lg border border-ink-700 bg-ink-900 text-sm text-ink-500">
      {loading ? (
        <>
          <span className="live-dot" />
          차트를 그리고 있습니다
        </>
      ) : (
        '실행하면 차트가 여기에 표시됩니다'
      )}
    </div>
  );
}
