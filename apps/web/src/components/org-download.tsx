'use client';
import { api } from '@/lib/api';
import { useToast } from './providers';

/** Opens a two-minute download link for an organization document. */
export function useOrgDownload(orgId: string) {
  const toast = useToast();
  return async (docId: string) => {
    try { const r = await api<{ url: string }>(`/organizations/${orgId}/documents/${docId}/download`); window.open(r.url, '_blank', 'noopener'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
}
