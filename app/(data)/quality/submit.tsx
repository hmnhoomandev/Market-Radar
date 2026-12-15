'use client';

// A submit button that says what it is doing while its form is on the way: a fetch or an AI run takes a while, and a
// second click must not start it again.

import { useFormStatus } from 'react-dom';
import { RadarSpinner } from '../../components/radar-spinner';

export function SubmitButton({ children, busy, ...props }: { busy: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending, action } = useFormStatus();
  const mine = pending && (props.formAction === undefined || action === props.formAction);
  return <button {...props} type="submit" disabled={pending || props.disabled}>{mine ? <><RadarSpinner size="sm" />{busy}</> : children}</button>;
}
