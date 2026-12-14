import type { BimModel } from './types';

export const IFC_PROFILE = 'DEVISIA_BIM_V1_5_IFC4X3_ADD2' as const;

export const IFC_LIMITS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  maxLines: 60_000,
  maxLineLength: 32_768,
  maxEntities: 50_000,
  maxSources: 32,
  maxLevels: 32,
  maxRooms: 256,
  maxWalls: 1_024,
  maxOpenings: 2_048,
  maxPlates: 256,
  maxPolygonPoints: 256,
  maxCoordinateM: 100_000,
  maxTextLength: 512,
});

export interface IfcIssue {
  code: string;
  message: string;
  stepId?: number;
  elementId?: string;
}

export interface IfcIgnoredEntity {
  stepId: number;
  type: string;
  reason: 'presentation-only';
}

export interface IfcExchangeManifest {
  schema: 'IFC4X3_ADD2';
  profile: typeof IFC_PROFILE;
  units: 'metre';
  modelRevision: number;
  entityCount: number;
  guidByElementId: Readonly<Record<string, string>>;
}

export type IfcExportResult =
  | { ok: true; text: string; manifest: IfcExchangeManifest }
  | { ok: false; issues: IfcIssue[] };

export type IfcImportResult =
  | {
    ok: true;
    model: BimModel;
    manifest: IfcExchangeManifest;
    ignoredEntities: IfcIgnoredEntity[];
  }
  | { ok: false; issues: IfcIssue[]; ignoredEntities: IfcIgnoredEntity[] };

export const IFC_IGNORED_ENTITY_TYPES = new Set([
  'IFCCOLOURRGB',
  'IFCPRESENTATIONLAYERASSIGNMENT',
  'IFCPRESENTATIONSTYLEASSIGNMENT',
  'IFCSTYLEDITEM',
  'IFCSURFACESTYLE',
  'IFCSURFACESTYLERENDERING',
]);

export const IFC_SUPPORTED_ENTITY_TYPES = new Set([
  'IFCARBITRARYCLOSEDPROFILEDEF', 'IFCAXIS2PLACEMENT2D', 'IFCAXIS2PLACEMENT3D',
  'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCCARTESIANPOINT', 'IFCDIRECTION',
  'IFCELEMENTQUANTITY', 'IFCEXTRUDEDAREASOLID', 'IFCGEOMETRICREPRESENTATIONCONTEXT',
  'IFCLOCALPLACEMENT', 'IFCOPENINGELEMENT', 'IFCPOLYLINE', 'IFCPRODUCTDEFINITIONSHAPE',
  'IFCPROJECT', 'IFCPROPERTYSET', 'IFCPROPERTYSINGLEVALUE', 'IFCQUANTITYAREA',
  'IFCQUANTITYLENGTH', 'IFCQUANTITYVOLUME', 'IFCRECTANGLEPROFILEDEF',
  'IFCRELAGGREGATES', 'IFCRELCONTAINEDINSPATIALSTRUCTURE', 'IFCRELDEFINESBYPROPERTIES',
  'IFCRELVOIDSELEMENT', 'IFCROOF', 'IFCSHAPEREPRESENTATION', 'IFCSIUNIT', 'IFCSITE',
  'IFCSLAB', 'IFCSPACE', 'IFCUNITASSIGNMENT', 'IFCWALL',
]);
