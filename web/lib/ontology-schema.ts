// GET /api/ontology/schema: every class with its properties and every
// relationship type, as data/schemas.py declares them. The API builds the
// document from the declarations (api/services/ontology_schema.py) and does
// not ask Neptune, so the numbers here are counts of declarations, not of
// loaded nodes.
//
// Keys an API image older than this page does not send are optional. The
// page reads them through guards and shows — for a value it did not get.

import { apiGet } from '@/lib/api-client';

/** What the loader (data/loader/cypher_bulk.py) does with a property:
 *  `node` writes it as a node property when the record has a value,
 *  `dropped` leaves it out of the node (a list or an object). */
export type FieldStorage = 'node' | 'dropped';

export interface SchemaField {
  name: string;
  /** `str`, `int`, `float`, `list[str]`, `dict`. An optional field carries the
   *  type of its value; `required` says whether the value may be missing. */
  type: string;
  /** Allowed values of an enumerated field, empty otherwise. */
  values?: (string | number | boolean | null)[];
  required: boolean;
  /** Holds the id the object explorer looks a node up by. */
  identifier?: boolean;
  /** The fixed default, `null` included. The key is absent when the field is
   *  required or when a factory computes the value for each record. A default
   *  JSON cannot hold arrives as text. */
  default?: unknown;
  /** Absent when the loader code does not show what happens to the property. */
  storage?: FieldStorage;
}

export interface SchemaClass {
  /** Class name in data/schemas.py. */
  name: string;
  /** Neptune label. Differs from `name` for SurveyResponse and CampaignSms. */
  label?: string | null;
  /** `/objects/<slug>`. */
  slug?: string | null;
  /** The id property of the object registry. The loader adds it to the node
   *  when no declared property carries it. */
  id_prop?: string | null;
  /** The loader has a node mapping for the class. It does not say that a load
   *  has run. */
  loaded?: boolean;
  fields?: SchemaField[];
}

export interface SchemaRelationPair {
  /** Class names in data/schemas.py. */
  source: string;
  target: string;
}

export interface SchemaRelationType {
  edge: string;
  /** Every `(source)-[:edge]->(target)` that declares this type. */
  pairs: SchemaRelationPair[];
}

export interface OntologySchema {
  class_count?: number;
  property_count?: number;
  /** Declared class pairs. One type can join several pairs. */
  relation_count?: number;
  relation_type_count?: number;
  classes?: SchemaClass[];
  relations?: { source: string; edge: string; target: string }[];
  relation_types?: SchemaRelationType[];
}

export function ontologySchema(): Promise<OntologySchema> {
  return apiGet<OntologySchema>('/ontology/schema');
}
