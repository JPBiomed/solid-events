/**
 * The vocabularies this app writes.
 *
 * - schema.org for the event itself (`schema:Event`), so the federated
 *   calendar, the map, search engines and UiTdatabank mappings read it without
 *   a translation. The public event shape is agreed with the calendar app
 *   (JPBiomed/solid-events-calendar): change it there and here together, and
 *   in docs/data-model.md.
 * - `mom:` for what links an event into Maps of Making (its space, activities,
 *   machines, publication state), in the Maps of Making ontology's own
 *   namespace (`event.ttl` there). Events saved before December 2026 carry a
 *   placeholder address instead: it is still read (`MOM_OLD`), and replaced
 *   the next time the event is saved.
 * - `ev:` for this app's private working terms (tasks, reminders, lessons,
 *   templates) that the PRD lists as "to define in mom:". Terms are only ever
 *   added, never renamed: documents on pods carry these IRIs, and the Matrix
 *   bot writes the same ones. When `mom:` defines an equivalent, add it beside
 *   the `ev:` term rather than replacing it.
 * - Dublin Core for when and by whom.
 */
export const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

const ns = (base: string) => (term: string) => base + term;

export const SCHEMA = ns("https://schema.org/");
export const DCT = ns("http://purl.org/dc/terms/");
export const XSD = ns("http://www.w3.org/2001/XMLSchema#");
/** Shared with the calendar app. */
export const MOM = ns("https://mapsofmaking.org/ns/mom#");
/** The placeholder this app wrote at first. Read, never written. */
export const MOM_OLD = ns("https://mapsofmaking.org/ns#");
/** This app's own terms. Not dereferenceable yet; IRIs are only compared. */
export const EV = ns("https://w3id.org/solid-events/vocab#");

/** The shared standard events are written in (mapsofmaking_ontology, `standards/event/1`). */
export const EVENT_STANDARD = "https://mapsofmaking.org/ns/standards/event/1";
