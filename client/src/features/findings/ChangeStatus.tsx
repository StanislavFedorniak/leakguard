import {
  canTransition,
  FINDING_COMMENT_MAX_LENGTH,
  FINDING_STATUSES,
  type FindingDetails,
  type FindingStatus,
} from '@leakguard/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/TextArea';
import { useChangeStatus } from './useFindings';

type ChangeStatusProps = {
  finding: FindingDetails;
};

const REASONS: Readonly<Record<number, string>> = {
  409: 'changed',
  422: 'secret',
};

export function ChangeStatus({ finding }: ChangeStatusProps) {
  const { t } = useTranslation();
  const [comment, setComment] = useState('');
  const { mutate, isPending, error } = useChangeStatus(finding);
  const { status } = finding;

  const change = (to: FindingStatus) =>
    mutate(
      { from: status, to, comment: comment.trim() || undefined },
      // After a refusal the text stays, so that it can be corrected.
      { onSuccess: () => setComment('') },
    );

  const reason = error instanceof ApiError ? REASONS[error.status] : undefined;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('findings.change.title')}</h2>
      <TextArea
        label={t('findings.change.comment')}
        hint={t('findings.change.commentHint')}
        value={comment}
        maxLength={FINDING_COMMENT_MAX_LENGTH}
        readOnly={isPending}
        onChange={setComment}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {FINDING_STATUSES.filter((to) => canTransition(status, to)).map((to) => (
          <Button
            key={to}
            variant={to === 'resolved' ? 'primary' : 'secondary'}
            disabled={isPending}
            onClick={() => change(to)}
          >
            {t(`findings.change.to.${to}`)}
          </Button>
        ))}
      </div>
      {error && <Alert>{t(`findings.change.error.${reason ?? 'unknown'}`)}</Alert>}
    </section>
  );
}
