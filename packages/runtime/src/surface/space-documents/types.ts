/** The Desk editor's typed client for specs/platform/v0/space-documents.openapi.yaml. */
export type DocumentStatus = "active" | "archived";
export type Visibility = "public" | "private";
export type Policy = "members" | "managers";
export interface Author {
  kind: string;
  user_id?: string | null;
  user_name?: string | null;
  agent_name?: string | null;
}
export interface DocumentRow {
  id: string;
  title: string;
  icon?: string | null;
  revision: number;
  status: DocumentStatus;
  visibility: Visibility;
  post_policy: Policy;
  updated_at: string;
  updated_by?: Author | null;
  can_edit: boolean;
}
export interface ListedDocument extends DocumentRow {
  excerpt: string;
}
export interface DocumentPerson {
  user_id: string;
  display_name: string;
  is_owner?: boolean | null;
}
export interface DocumentRoster {
  viewerId: string;
  people: DocumentPerson[];
}
export interface SpaceDocument extends DocumentRow {
  space_id: string;
  body: string;
  can_manage: boolean;
  created_by?: Author | null;
  people?: DocumentPerson[];
}
export interface DocumentQuery {
  q?: string;
  status: DocumentStatus;
  limit: number;
  offset: number;
}
export interface DocumentPage {
  items: ListedDocument[];
  total: number;
  can_create: boolean;
  can_manage: boolean;
}
export interface Access {
  visibility?: Visibility;
  post_policy?: Policy;
  people?: string[];
}
export interface NewDocument extends Access {
  title: string;
  body?: string;
  icon?: string;
}
export interface DocumentEdit {
  title?: string;
  body?: string;
  icon?: string | null;
  base_revision: number;
}
export interface Revision {
  revision: number;
  title: string;
  created_at: string;
  written_by?: Author | null;
}
export interface RevisionBody extends Revision {
  body: string;
  document_id: string;
}
export interface History {
  current_revision: number;
  items: Revision[];
}
export interface DocumentClient {
  people(space: string): Promise<DocumentRoster>;
  list(space: string, query: DocumentQuery): Promise<DocumentPage>;
  get(space: string, id: string): Promise<SpaceDocument>;
  create(space: string, doc: NewDocument): Promise<SpaceDocument>;
  edit(space: string, id: string, edit: DocumentEdit): Promise<SpaceDocument>;
  settings(space: string, id: string, access: Access): Promise<SpaceDocument>;
  history(space: string, id: string): Promise<History>;
  revision(space: string, id: string, revision: number): Promise<RevisionBody>;
  restoreRevision(
    space: string,
    id: string,
    revision: number,
    base: number,
  ): Promise<SpaceDocument>;
  archive(space: string, id: string): Promise<SpaceDocument>;
  restore(space: string, id: string): Promise<SpaceDocument>;
  remove(space: string, id: string): Promise<void>;
}
