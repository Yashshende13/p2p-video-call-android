import React from 'react';
import {describePermissionIssue} from '../permissions/permissionHelpers';
import type {CallPermissions} from '../permissions/permissionHelpers';
import {Banner} from './Banner';
import type {BannerAction} from './Banner';

interface Props {
  permissions: CallPermissions | null;
  onRetry: () => void;
  onOpenSettings: () => void;
}

/** Explains a missing microphone (blocking) or camera (audio-only) permission. */
export function PermissionNotice({
  permissions,
  onRetry,
  onOpenSettings,
}: Props): React.JSX.Element | null {
  const issue = permissions ? describePermissionIssue(permissions) : null;
  if (!issue) {
    return null;
  }
  const actions: BannerAction[] = [];
  if (issue.canRetry) {
    actions.push({label: 'Try again', onPress: onRetry});
  }
  if (issue.needsSettings) {
    actions.push({label: 'Open settings', onPress: onOpenSettings});
  }
  return (
    <Banner
      testID="permission-notice"
      tone={issue.severity === 'blocking' ? 'danger' : 'info'}
      title={issue.title}
      message={issue.message}
      actions={actions}
    />
  );
}
