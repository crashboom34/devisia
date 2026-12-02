'use client';

import AiRoutingSelector from '@/components/AiRoutingSelector';

interface Props {
  organizationId: string;
}

/** Compatibility wrapper for the former model selector. */
export default function ModelSelector({ organizationId }: Props) {
  return <AiRoutingSelector organizationId={organizationId} onPreferenceChange={() => undefined} />;
}
