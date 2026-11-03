// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateLeadFormInput,
  LeadFormDetail,
  LeadFormRow,
  UpdateLeadFormInput,
} from '@vaani/shared';
import { authDelete, authGet, authPatch, authPost } from '@/lib/api';

export const LEAD_FORMS_KEY = ['lead-forms'] as const;

export function useLeadForms(enabled = true) {
  return useQuery({
    queryKey: LEAD_FORMS_KEY,
    queryFn: () => authGet<LeadFormRow[]>('/lead-forms'),
    enabled,
    retry: 0,
  });
}

export function useLeadForm(formId: string | null) {
  return useQuery({
    queryKey: ['lead-forms', formId],
    queryFn: () => authGet<LeadFormDetail>(`/lead-forms/${formId}`),
    enabled: formId !== null,
    retry: 0,
  });
}

export function useCreateLeadForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLeadFormInput) => authPost<LeadFormRow>('/lead-forms', input),
    onSuccess: () => client.invalidateQueries({ queryKey: LEAD_FORMS_KEY }),
  });
}

export function useUpdateLeadForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateLeadFormInput }) =>
      authPatch<LeadFormDetail>(`/lead-forms/${id}`, input),
    onSuccess: (detail) => {
      client.setQueryData(['lead-forms', detail.id], detail);
      void client.invalidateQueries({ queryKey: LEAD_FORMS_KEY });
    },
  });
}

export function useDeleteLeadForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => authDelete<void>(`/lead-forms/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: LEAD_FORMS_KEY }),
  });
}
