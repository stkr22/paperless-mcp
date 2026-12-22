import { CallToolResult } from "@modelcontextprotocol/sdk/types";
import { PaperlessAPI } from "./PaperlessAPI";
import { Document, DocumentsResponse } from "./types";
import { NamedItem } from "./utils";

interface CustomField {
  field: number;
  name: string;
  value: string | number | boolean | object | null;
}

type DroppedDocumentField =
  | "content"
  | "created_date"
  | "deleted_at"
  | "archived_file_name"
  | "user_can_change"
  | "is_shared_by_requester";

export interface EnhancedDocument
  extends Omit<
    Document,
    "correspondent" | "document_type" | "tags" | "custom_fields" | DroppedDocumentField
  > {
  correspondent: NamedItem | null;
  document_type: NamedItem | null;
  tags: NamedItem[];
  custom_fields: CustomField[];
}

export async function convertDocsWithNames(
  document: Document,
  api: PaperlessAPI
): Promise<CallToolResult>;
export async function convertDocsWithNames(
  documentsResponse: DocumentsResponse,
  api: PaperlessAPI
): Promise<CallToolResult>;
export async function convertDocsWithNames(
  input: Document | DocumentsResponse,
  api: PaperlessAPI
): Promise<CallToolResult> {
  if ("results" in input) {
    const { all, results, ...paginationMeta } = input;
    const enhancedResults = await enhanceDocumentsArray(results || [], api);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            ...paginationMeta,
            results: enhancedResults,
          }),
        },
      ],
    };
  }

  const [enhanced] = await enhanceDocumentsArray([input], api);
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(enhanced),
      },
    ],
  };
}

/**
 * A failed lookup yields no names, so callers show ids instead. The document
 * request itself has succeeded by then, and for an update the write is done:
 * reporting an error would make an agent repeat it.
 */
async function lookupNames(
  isReferenced: boolean,
  fetchItems: () => Promise<{ results: NamedItem[] }>
): Promise<Map<number, string>> {
  if (!isReferenced) return new Map();
  try {
    const { results } = await fetchItems();
    return new Map((results || []).map((item) => [item.id, item.name]));
  } catch {
    return new Map();
  }
}

function withName(id: number, names: Map<number, string>): NamedItem;
function withName(id: number | null, names: Map<number, string>): NamedItem | null;
function withName(id: number | null, names: Map<number, string>): NamedItem | null {
  // Also passes through undefined, for a field excluded by the `fields` filter.
  return id == null ? id : { id, name: names.get(id) || String(id) };
}

async function enhanceDocumentsArray(
  documents: Document[],
  api: PaperlessAPI
): Promise<EnhancedDocument[]> {
  if (!documents?.length) {
    return [];
  }

  const [correspondentMap, documentTypeMap, tagMap, customFieldMap] =
    await Promise.all([
      lookupNames(documents.some((doc) => Boolean(doc.correspondent)), () =>
        api.getCorrespondents("page_size=100000")
      ),
      lookupNames(documents.some((doc) => Boolean(doc.document_type)), () =>
        api.getDocumentTypes()
      ),
      lookupNames(documents.some((doc) => Boolean(doc.tags?.length)), () => api.getTags()),
      lookupNames(documents.some((doc) => Boolean(doc.custom_fields?.length)), () =>
        api.getCustomFields()
      ),
    ]);

  return documents
    .map((doc) => {
      const {
        content,
        created_date,
        deleted_at,
        archived_file_name,
        user_can_change,
        is_shared_by_requester,
        ...slim
      } = doc;
      return slim;
    })
    .map((doc) => ({
      ...doc,
      correspondent: withName(doc.correspondent, correspondentMap),
      document_type: withName(doc.document_type, documentTypeMap),
      tags: Array.isArray(doc.tags)
        ? doc.tags.map((tagId) => withName(tagId, tagMap))
        : doc.tags,
      custom_fields: Array.isArray(doc.custom_fields)
        ? doc.custom_fields.map((field) => ({
            field: field.field,
            name: customFieldMap.get(field.field) || String(field.field),
            value: field.value,
          }))
        : doc.custom_fields,
    }));
}
