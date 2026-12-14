'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Copy,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Users as UsersIcon,
} from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { MatrixObject, MatrixResponse, Role, RoleGrant } from '@/lib/types';
import { useCan, usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const ACTIONS = [
  { key: 'can_view', label: 'View' },
  { key: 'can_add', label: 'Add' },
  { key: 'can_edit', label: 'Edit' },
  { key: 'can_delete', label: 'Delete' },
  { key: 'can_export', label: 'Export' },
  { key: 'can_approve', label: 'Approve' },
] as const;

type ActionKey = (typeof ACTIONS)[number]['key'];

const EMPTY_GRANT: RoleGrant = {
  object_id: 0,
  can_view: false,
  can_add: false,
  can_edit: false,
  can_delete: false,
  can_export: false,
  can_approve: false,
};

function grantsToMap(grants: RoleGrant[] | undefined): Map<number, RoleGrant> {
  const m = new Map<number, RoleGrant>();
  for (const g of grants ?? []) m.set(g.object_id, { ...g });
  return m;
}

/** Client-side mirror of the server dependency rule. */
function applyDependency(map: Map<number, RoleGrant>, objectId: number, key: ActionKey, checked: boolean) {
  const g = map.get(objectId) ?? { ...EMPTY_GRANT, object_id: objectId };
  const next = { ...g, [key]: checked };
  if (key !== 'can_view' && checked) next.can_view = true;
  if (key === 'can_view' && !checked) {
    next.can_add = next.can_edit = next.can_delete = next.can_export = next.can_approve = false;
  }
  map.set(objectId, next);
}

function MatrixEditor({ role, objects, onClose }: { role: Role; objects: MatrixObject[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const canEdit = useCan('roles', 'EDIT');
  const [grants, setGrants] = useState<Map<number, RoleGrant>>(() => grantsToMap(role.permissions));
  const [dirty, setDirty] = useState(false);

  const modules = useMemo(() => {
    const byModule = new Map<string, MatrixObject[]>();
    for (const o of objects) {
      const key = `${o.module_sort ?? 999}-${o.module_name ?? 'Other'}`;
      const list = byModule.get(key) ?? [];
      list.push(o);
      byModule.set(key, list);
    }
    return [...byModule.entries()].map(([key, objs]) => ({
      key,
      name: objs[0]?.module_name ?? 'Other',
      objects: objs.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    }));
  }, [objects]);

  const save = useMutation({
    mutationFn: () =>
      apiFetch(`/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: { grants: [...grants.values()].filter((g) => g.object_id > 0) },
      }),
    onSuccess: () => {
      toast.success(`Permissions saved for ${role.name}`);
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      void queryClient.invalidateQueries({ queryKey: ['permissions'] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const toggle = (objectId: number, key: ActionKey, checked: boolean) => {
    setGrants((prev) => {
      const next = new Map(prev);
      applyDependency(next, objectId, key, checked);
      return next;
    });
    setDirty(true);
  };

  const setAllForObject = (objectId: number, value: boolean) => {
    setGrants((prev) => {
      const next = new Map(prev);
      const g = next.get(objectId) ?? { ...EMPTY_GRANT, object_id: objectId };
      next.set(objectId, {
        ...g,
        can_view: value,
        can_add: value,
        can_edit: value,
        can_delete: value,
        can_export: value,
        can_approve: value,
      });
      return next;
    });
    setDirty(true);
  };

  const setColumn = (key: ActionKey, value: boolean) => {
    setGrants((prev) => {
      const next = new Map(prev);
      for (const o of objects) {
        const g = next.get(o.id) ?? { ...EMPTY_GRANT, object_id: o.id };
        const updated = { ...g, [key]: value };
        if (key !== 'can_view' && value) updated.can_view = true;
        if (key === 'can_view' && !value) {
          updated.can_add = updated.can_edit = updated.can_delete = updated.can_export = updated.can_approve = false;
        }
        next.set(o.id, updated);
      }
      return next;
    });
    setDirty(true);
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4" aria-hidden />
          Permission matrix — {role.name}
          {role.is_system && <Badge variant="secondary">system</Badge>}
        </CardTitle>
        <div className="flex gap-2">
          <Button variant={dirty ? 'default' : 'outline'} size="sm" onClick={() => save.mutate()} disabled={!dirty || save.isPending || !canEdit}>
            {save.isPending ? 'Saving…' : 'Save permissions'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">Menu / Object</TableHead>
              <TableHead className="w-20 text-center">All</TableHead>
              {ACTIONS.map((a) => (
                <TableHead key={a.key} className="w-20 text-center">
                  <button
                    type="button"
                    className="text-xs font-medium text-primary hover:underline"
                    onClick={() => setColumn(a.key, true)}
                    title={`Grant ${a.label} on all`}
                  >
                    {a.label}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {modules.map((mod) => (
              <ModuleRows
                key={mod.key}
                name={mod.name}
                objects={mod.objects}
                grants={grants}
                disabled={!canEdit}
                onToggle={toggle}
                onSetAll={setAllForObject}
              />
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ModuleRows({
  name,
  objects,
  grants,
  disabled,
  onToggle,
  onSetAll,
}: {
  name: string;
  objects: MatrixObject[];
  grants: Map<number, RoleGrant>;
  disabled: boolean;
  onToggle: (id: number, key: ActionKey, v: boolean) => void;
  onSetAll: (id: number, v: boolean) => void;
}) {
  return (
    <>
      <TableRow className="bg-muted/50">
        <TableCell colSpan={8} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {name}
        </TableCell>
      </TableRow>
      {objects.map((o) => {
        const g = grants.get(o.id) ?? EMPTY_GRANT;
        return (
          <TableRow key={o.id}>
            <TableCell className="pl-6 text-sm">{o.name ?? `#${o.id}`}</TableCell>
            <TableCell className="text-center">
              <input
                type="checkbox"
                aria-label={`All permissions for ${o.name}`}
                checked={ACTIONS.every((a) => g[a.key])}
                disabled={disabled}
                onChange={(e) => onSetAll(o.id, e.target.checked)}
              />
            </TableCell>
            {ACTIONS.map((a) => (
              <TableCell key={a.key} className="text-center">
                <input
                  type="checkbox"
                  aria-label={`${a.label} for ${o.name}`}
                  checked={g[a.key]}
                  disabled={disabled}
                  onChange={(e) => onToggle(o.id, a.key, e.target.checked)}
                />
              </TableCell>
            ))}
          </TableRow>
        );
      })}
    </>
  );
}

export default function RolesPage() {
  const queryClient = useQueryClient();
  const canView = useCan('roles', 'VIEW');
  const canAdd = useCan('roles', 'ADD');
  const canDelete = useCan('roles', 'DELETE');
  const { data: summary } = usePermissions();

  const [matrixRole, setMatrixRole] = useState<Role | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const { data: roles, isPending, isError, error } = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<Role[]>('/roles'),
    enabled: canView,
  });

  const matrix = useQuery({
    queryKey: ['roles', 'matrix'],
    queryFn: () => apiFetch<MatrixResponse>('/roles/matrix'),
    enabled: canView && matrixRole !== null,
  });

  // hydrate permissions when opening the matrix
  const openMatrix = async (role: Role) => {
    const full = await apiFetch<Role>(`/roles/${role.id}`);
    setMatrixRole(full);
  };

  const create = useMutation({
    mutationFn: () => apiFetch<Role>('/roles', { method: 'POST', body: { name: newName, description: newDesc || null } }),
    onSuccess: () => {
      toast.success('Role created');
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Create failed'),
  });

  const clone = useMutation({
    mutationFn: (id: number) => apiFetch<Role>(`/roles/${id}/clone`, { method: 'POST', body: {} }),
    onSuccess: () => {
      toast.success('Role cloned');
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Clone failed'),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Role deleted');
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Delete failed'),
  });

  if (summary && !canView) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm">
        You do not have permission to view roles. Contact your administrator.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Roles &amp; Permissions</h1>
          <p className="text-sm text-muted-foreground">
            Manage roles and the object-level permission matrix for your company
          </p>
        </div>
        {canAdd && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus /> New role
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {isPending ? 'Loading…' : `${roles?.length ?? 0} role${(roles?.length ?? 0) === 1 ? '' : 's'}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isPending ? (
            <div className="space-y-2 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Failed to load roles'}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Slug</TableHead>
                  <TableHead className="text-center">Users</TableHead>
                  <TableHead className="text-center">Objects</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(roles ?? []).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      {r.name}
                      {r.is_system && <Badge variant="secondary" className="ml-2">system</Badge>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.slug}</TableCell>
                    <TableCell className="text-center"><UsersIcon className="inline h-3.5 w-3.5 text-muted-foreground" /> {r.assigned_users ?? 0}</TableCell>
                    <TableCell className="text-center">{r.permission_objects ?? 0}</TableCell>
                    <TableCell>{r.status_id === 40 ? <Badge variant="destructive">Inactive</Badge> : <Badge variant="success">Active</Badge>}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void openMatrix(r)}>
                          <Pencil /> Permissions
                        </Button>
                        {canAdd && (
                          <Button variant="ghost" size="sm" onClick={() => clone.mutate(r.id)} disabled={clone.isPending}>
                            <Copy /> Clone
                          </Button>
                        )}
                        {canDelete && !r.is_system && (
                          <Button variant="ghost" size="sm" onClick={() => { if (confirm(`Delete role "${r.name}"?`)) remove.mutate(r.id); }} disabled={remove.isPending}>
                            <Trash2 className="text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {matrixRole && (
        matrix.isPending ? (
          <Card><CardContent className="space-y-2 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</CardContent></Card>
        ) : matrix.isError ? (
          <p className="text-sm text-destructive">{matrix.error instanceof Error ? matrix.error.message : 'Failed to load matrix'}</p>
        ) : (
          <MatrixEditor role={matrixRole} objects={matrix.data?.objects ?? []} onClose={() => setMatrixRole(null)} />
        )
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New role</DialogTitle>
            <DialogDescription>Creates an empty role — assign permissions via the matrix afterwards.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium" htmlFor="role-name">Name</label>
              <Input id="role-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Sales Manager" />
            </div>
            <div>
              <label className="text-sm font-medium" htmlFor="role-desc">Description</label>
              <Input id="role-desc" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={() => create.mutate()} disabled={!newName.trim() || create.isPending}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
