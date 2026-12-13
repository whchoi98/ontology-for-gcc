// The submit button of a scenario form. While a run is in flight it is
// replaced by 「중단」, so a long stream can be cancelled where it was started.
//
// The two buttons carry distinct `key`s on purpose. Without them React
// reuses the one <button>: inside the click that stops a run its `type`
// becomes `submit`, and the browser submits the form — the run restarts.

import { Square } from 'lucide-react';

interface Props {
  running: boolean;
  onStop: () => void;
  /** Label of the idle button: 「분석」, 「검색」, 「생성」. */
  label: string;
  /** Icon of the idle button (a lucide element). */
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Click handler when the button is not inside a <form>. Inside one, leave
   *  it out: the button submits the form. */
  onRun?: () => void;
  className?: string;
}

export function RunButton({ running, onStop, label, icon, disabled, onRun, className = '' }: Props) {
  if (running) {
    return (
      <button key="stop" type="button" onClick={onStop} className={`btn btn-secondary ${className}`.trim()}>
        <Square strokeWidth={1.5} />
        중단
      </button>
    );
  }
  return (
    <button
      key="run"
      type={onRun ? 'button' : 'submit'}
      onClick={onRun}
      disabled={disabled}
      className={`btn btn-primary ${className}`.trim()}
    >
      {icon}
      {label}
    </button>
  );
}
