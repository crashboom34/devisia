import type { PlanMeasurement } from './types';

export function mapMeasurement(row: any): PlanMeasurement {
  return {
    id: row.id,
    documentVersionId: row.document_version_id,
    pageNumber: row.page_number,
    kind: row.kind,
    label: row.label,
    quantity: Number(row.quantity),
    unit: row.unit,
    method: row.method,
    source: row.source,
    assumptions: row.assumptions,
    status: row.status,
    validatedAt: row.validated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
