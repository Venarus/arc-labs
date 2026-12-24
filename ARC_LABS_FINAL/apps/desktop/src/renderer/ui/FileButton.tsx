import type { ReactNode } from 'react';

/** A button that lets the user pick files and hands over their text. Nothing is read before that. */
export function FileButton({ icon, accept, testId, multiple, primary, onText, children }: { icon: ReactNode; accept: string; testId: string; multiple?: boolean; primary?: boolean; onText(files: { name: string; text: string }[]): void; children: ReactNode }) {
  return (
    <label className={`nl-button nl-button--${primary ? 'primary' : 'secondary'} nl-sim-file`}>
      {icon}
      <span className="nl-button__label">{children}</span>
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        data-testid={testId}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) void Promise.all(files.map(async (file) => ({ name: file.name, text: file.size > 32 * 1024 * 1024 ? '' : await file.text() }))).then(onText);
        }}
      />
    </label>
  );
}
