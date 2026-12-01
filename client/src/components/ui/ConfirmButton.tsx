import { useState } from 'react';
import { Button } from './Button';

type ConfirmButtonProps = {
  /** `confirm` replaces `action` after the first click. Both name what is deleted. */
  labels: { action: string; confirm: string; cancel: string };
  texts: { action: string; confirm: string };
  disabled?: boolean;
  onConfirm: () => void;
};

/** For what cannot be undone: the first click only asks. */
export function ConfirmButton({ labels, texts, disabled, onConfirm }: ConfirmButtonProps) {
  const [isAsking, setIsAsking] = useState(false);

  if (!isAsking) {
    return (
      <Button
        variant="secondary"
        label={labels.action}
        disabled={disabled}
        onClick={() => setIsAsking(true)}
      >
        {texts.action}
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap justify-end gap-2">
      <Button
        variant="danger"
        label={labels.confirm}
        disabled={disabled}
        onClick={() => {
          setIsAsking(false);
          onConfirm();
        }}
      >
        {texts.confirm}
      </Button>
      <Button variant="secondary" onClick={() => setIsAsking(false)}>
        {labels.cancel}
      </Button>
    </span>
  );
}
