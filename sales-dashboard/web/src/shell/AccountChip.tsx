// The signed-in account in every header: avatar, role and data scope in one chip, with a compact sign-out button.
import { Icon } from './Icon';

type Props = {
  initials: string;
  label: string;
  role: string;
  scope: string;
  onSignOut: () => void;
};

export function AccountChip({ initials, label, role, scope, onSignOut }: Props) {
  return (
    <div className="account-chip">
      <span className={`av avatar-${role}`} aria-hidden="true">{initials}</span>
      <span className="account-chip-text">
        <b>{label}</b>
        <small>{scope}</small>
      </span>
      <span className="vh">Signed in as {label}, {scope}</span>
      <button type="button" className="account-chip-out" onClick={onSignOut} aria-label="Sign out" title="Sign out"><Icon name="signOut" /></button>
    </div>
  );
}
