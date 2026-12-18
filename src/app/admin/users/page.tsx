"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  AlertCircle,
  Sliders,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { showSystemToast } from "@/components/ui/SystemToast";
import { RoleModel, ModuleKey } from "@/lib/types/roles";

interface UserItem {
  isCurrentUser: boolean;
  id: string;
  name: string;
  email: string;
  role: string;
  status: "ACTIVE" | "DISABLED";
  permissions?: string | null;
  createdAt: number;
}

interface TabDefinition {
  key: ModuleKey;
  label: string;
  description: string;
  defaultAdmin: boolean;
  defaultEmployee: boolean;
}

const AVAILABLE_TABS: TabDefinition[] = [
  {
    key: "dashboard",
    label: "Tableau de bord",
    description: "Indicateurs clés de performance, statistiques en temps réel et vision globale.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "requests",
    label: "Requêtes",
    description: "Demandes de congés, signatures d'autorisations et attribution de salaires.",
    defaultAdmin: true,
    defaultEmployee: true,
  },
  {
    key: "employees",
    label: "Employés",
    description: "Liste des collaborateurs, contrats de travail, fiches RH et invitations.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "branches",
    label: "Succursales",
    description: "Gestion des agences physiques, implantations et affectations du personnel.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "financial_ops",
    label: "Opérations financières",
    description: "Comptes bancaires, dépôts, retraits et écritures financières d'entreprise.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "financial_reports",
    label: "Rapports financiers",
    description: "Saisie quotidienne de caisse par les caissiers et synthèses financières consolidées.",
    defaultAdmin: true,
    defaultEmployee: true,
  },
  {
    key: "events",
    label: "Événements",
    description: "Agenda d'entreprise, réunions générales, diffusions et dates importantes.",
    defaultAdmin: true,
    defaultEmployee: true,
  },
  {
    key: "broadcast",
    label: "Échanges administratifs",
    description: "Transmission sécurisée et suivi de consultation des documents entre administrateurs.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "customer_space",
    label: "Espace client",
    description: "Fiches clients, carnet de contacts et suivi des relations partenaires.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "users",
    label: "Gestion des accès",
    description: "Attribution des rôles système, modification des permissions et signatures.",
    defaultAdmin: true,
    defaultEmployee: false,
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Historique d'activité, alertes directes et centre de notifications d'entreprise.",
    defaultAdmin: true,
    defaultEmployee: true,
  },
  {
    key: "configuration",
    label: "Configuration",
    description: "Profil personnel, changement de mot de passe et préférences système.",
    defaultAdmin: true,
    defaultEmployee: true,
  },
];

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Administrateur",
  ORGANIZATION_ADMIN: "Administrateur",
  EMPLOYEE: "Employé / Collaborateur",
  ADMINISTRATEUR: "Administrateur",
  COLLABORATEUR: "Employé / Collaborateur",
  CASHIER: "Employé / Collaborateur",
  CAISSIER: "Employé / Collaborateur",
  SECRETARY: "Employé / Collaborateur",
  RH: "Administrateur",
  FINANCIAL_MANAGER: "Administrateur",
  BRANCH_MANAGER: "Administrateur",
};

function getGrantedTabs(u: UserItem, initialRole = u.role) {
  const initialTabs = {} as Record<ModuleKey, boolean>;
  let parsedPerms: any = null;
  if (u.permissions) {
    try {
      parsedPerms =
        typeof u.permissions === "string"
          ? JSON.parse(u.permissions)
          : u.permissions;
    } catch (_) {}
  }

  const isTargetAdmin =
    initialRole === "ORGANIZATION_ADMIN" ||
    initialRole === "ADMINISTRATEUR" ||
    initialRole === "PDG";

  AVAILABLE_TABS.forEach((tab) => {
    if (parsedPerms && parsedPerms[tab.key] !== undefined) {
      initialTabs[tab.key] = Boolean(parsedPerms[tab.key]?.view);
    } else {
      initialTabs[tab.key] = isTargetAdmin ? tab.defaultAdmin : tab.defaultEmployee;
    }
  });

  return initialTabs;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [orgRoles, setOrgRoles] = useState<RoleModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Edit System Role & Tabs Drawer state
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>("ORGANIZATION_ADMIN");
  const [selectedTabs, setSelectedTabs] = useState<Record<ModuleKey, boolean>>({
    dashboard: true,
    requests: true,
    employees: true,
    branches: true,
    financial_ops: true,
    financial_reports: true,
    events: true,
    customer_space: true,
    users: true,
    notifications: true,
    configuration: true,
    broadcast: true,
  });
  const [savingRole, setSavingRole] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const [usersRes, rolesRes] = await Promise.all([
        fetch("/api/admin/users"),
        fetch("/api/admin/roles"),
      ]);
      const data = await usersRes.json();
      if (data.users) {
        setUsers(data.users);
      }
      if (rolesRes.ok) {
        const rolesData = await rolesRes.json();
        if (Array.isArray(rolesData.roles)) {
          setOrgRoles(rolesData.roles);
        }
      }
    } catch (err) {
      console.error("Failed to load users:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const dialogRef = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!editingUser || !dialog) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, [editingUser]);

  const customRoles = useMemo(
    () => orgRoles.filter((r) => !r.isSystem),
    [orgRoles]
  );

  const resolveRoleLabel = (roleValue: string) => {
    if (ROLE_LABELS[roleValue]) return ROLE_LABELS[roleValue];
    const customMatch = customRoles.find(
      (r) =>
        r.name.toLowerCase() === roleValue.toLowerCase() ||
        r.id.toLowerCase() === roleValue.toLowerCase()
    );
    return customMatch ? customMatch.name : roleValue;
  };

  const applyRoleDefaults = (role: string) => {
    const isTargetAdmin =
      role === "ORGANIZATION_ADMIN" ||
      role === "ADMINISTRATEUR" ||
      role === "PDG";

    const nextTabs: Record<ModuleKey, boolean> = {} as any;
    AVAILABLE_TABS.forEach((tab) => {
      nextTabs[tab.key] = isTargetAdmin ? tab.defaultAdmin : tab.defaultEmployee;
    });
    setSelectedTabs(nextTabs);
  };

  const setAllTabs = (granted: boolean) => {
    const nextTabs: Record<ModuleKey, boolean> = {} as any;
    AVAILABLE_TABS.forEach((tab) => {
      nextTabs[tab.key] = granted;
    });
    setSelectedTabs(nextTabs);
  };

  const toggleTab = (key: ModuleKey) => {
    setSelectedTabs((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const openEditRoleModal = (u: UserItem) => {
    if (u.isCurrentUser) return;
    if (u.role === "SUPER_ADMIN") {
      showSystemToast(
        "Le rôle Super Administrateur ne peut pas être modifié depuis cet espace.",
        "error"
      );
      return;
    }

    let initialRole = u.role === "CAISSIER" ? "CASHIER" : u.role;
    const matchedCustom = customRoles.find(
      (r) =>
        r.id.toLowerCase() === u.role.toLowerCase() ||
        r.name.toLowerCase() === u.role.toLowerCase()
    );
    if (matchedCustom) {
      initialRole = matchedCustom.name;
    }

    setEditingUser(u);
    setSelectedRole(initialRole);
    setSelectedTabs(getGrantedTabs(u, initialRole));
    setModalError(null);
  };

  const closeEditRoleModal = () => {
    if (savingRole) return;
    setEditingUser(null);
    setModalError(null);
  };

  const handleSaveRole = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingUser || editingUser.isCurrentUser || !selectedRole) return;

    setSavingRole(true);
    setModalError(null);
    try {
      // Build permissions payload
      const permissionsMap: Record<string, any> = {};
      AVAILABLE_TABS.forEach((tab) => {
        const isGranted = Boolean(selectedTabs[tab.key]);
        permissionsMap[tab.key] = {
          view: isGranted,
          create:
            isGranted &&
            (selectedRole === "ORGANIZATION_ADMIN" ||
              tab.key === "requests" ||
              tab.key === "financial_reports"),
          edit:
            isGranted &&
            (selectedRole === "ORGANIZATION_ADMIN" ||
              tab.key === "requests" ||
              tab.key === "configuration"),
          delete: isGranted && selectedRole === "ORGANIZATION_ADMIN",
        };
      });

      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: selectedRole,
          permissions: permissionsMap,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModalError(
          data.error || "Impossible de mettre à jour le rôle et les accès."
        );
        return;
      }

      const updatedRole = data.user?.role || selectedRole;
      const updatedPerms =
        data.user?.permissions || JSON.stringify(permissionsMap);

      setUsers((prev) =>
        prev.map((item) =>
          item.id === editingUser.id
            ? { ...item, role: updatedRole, permissions: updatedPerms }
            : item
        )
      );

      showSystemToast(
        `Les accès et onglets de ${editingUser.name} ont été enregistrés avec succès.`,
        "success"
      );

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("rkonekte_permissions_updated"));
      }

      setEditingUser(null);
    } catch (_) {
      setModalError("Erreur réseau lors de la mise à jour des accès.");
    } finally {
      setSavingRole(false);
    }
  };

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchSearch =
        u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        u.email.toLowerCase().includes(searchQuery.toLowerCase());
      const matchRole =
        roleFilter === "ALL" ||
        u.role === roleFilter ||
        (roleFilter === "CASHIER" && u.role === "CAISSIER");
      const matchStatus = statusFilter === "ALL" || u.status === statusFilter;
      return matchSearch && matchRole && matchStatus;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const activeTabsCount = useMemo(() => {
    return Object.values(selectedTabs).filter(Boolean).length;
  }, [selectedTabs]);

  return (
    <div className="space-y-6">
      {/* 1. TOP HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#062653] tracking-tight">
            Liste des utilisateurs
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Gestion des comptes d'accès, affectation des rôles et contrôle des onglets accordés.
          </p>
        </div>

        <Link
          href="/admin/employees"
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors flex items-center gap-2 self-start cursor-pointer"
        >
          <Users className="w-4 h-4 text-white" />
          Habiliter un employé
        </Link>
      </div>

      {/* 2. SEARCH & FILTER BAR */}
      <div className="bg-white p-4 rounded-xl shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="Rechercher par nom, email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-3 bg-[#F4F6F9] rounded-lg text-xs text-[#263445] placeholder-[#64748B] focus:bg-white transition-colors"
          />
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
        </div>

        <div className="flex flex-wrap gap-2.5 items-center">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Rôle :</span>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 px-3 bg-[#F4F6F9] rounded-lg text-xs font-semibold text-[#263445] focus:bg-white transition-colors"
            >
              <option value="ALL">Tous les rôles</option>
              <option value="ORGANIZATION_ADMIN">Administrateur</option>
              <option value="EMPLOYEE">Employé / Collaborateur</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Statut :</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 bg-[#F4F6F9] rounded-lg text-xs font-semibold text-[#263445] focus:bg-white transition-colors"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="ACTIVE">Actif</option>
              <option value="DISABLED">Désactivé</option>
            </select>
          </div>
        </div>
      </div>

      {/* 3. TABLE OF USERS */}
      <div className="bg-white rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Chargement des utilisateurs...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Aucun utilisateur ne correspond aux filtres.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-slate-200 text-[#062653] font-bold">
                  <th className="px-5 py-3">Utilisateur</th>
                  <th className="px-5 py-3">Rôle système</th>
                  <th className="px-5 py-3">Onglets accordés</th>
                  <th className="px-5 py-3">Statut</th>
                  <th className="px-5 py-3">Créé le</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredUsers.map((u) => {
                  const isSuperAdminTarget = u.role === "SUPER_ADMIN";
                  const grantedCount = Object.values(getGrantedTabs(u)).filter(Boolean).length;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#062653] text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {u.name.substring(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-bold text-[#062653]">{u.name}</div>
                            <div className="text-[11px] text-[#64748B] font-mono">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-[#062653]">
                        {resolveRoleLabel(u.role)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          {grantedCount} / {AVAILABLE_TABS.length} onglets
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={u.status} size="sm" />
                      </td>
                      <td className="px-5 py-3.5 text-[#64748B]">
                        {new Date(u.createdAt).toLocaleDateString("fr-FR", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {u.isCurrentUser ? (
                          <span
                            className="inline-flex rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600"
                            title="Vous ne pouvez pas modifier vos propres accès."
                          >
                            Compte connecté
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditRoleModal(u)}
                            disabled={isSuperAdminTarget}
                            title={
                              isSuperAdminTarget
                                ? "Rôle Super Administrateur protégé"
                                : "Modifier les accès et les onglets accordés"
                            }
                            aria-label={`Gérer les onglets de ${u.name}`}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                              isSuperAdminTarget
                                ? "text-[#94A3B8] opacity-40 cursor-not-allowed bg-slate-100"
                                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 border border-emerald-200/80 cursor-pointer shadow-2xs"
                            }`}
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Gérer les onglets</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingUser && (
        <dialog
          ref={dialogRef}
          aria-labelledby="access-title"
          onCancel={(event) => {
            event.preventDefault();
            closeEditRoleModal();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeEditRoleModal();
          }}
          className="fixed inset-y-0 left-auto right-0 !m-0 h-[100dvh] max-h-none w-[96vw] max-w-2xl overflow-hidden bg-white p-0 text-[#062653] shadow-xl backdrop:bg-slate-950/40 animate-slide-in-right motion-reduce:!animate-none"
        >
          <form onSubmit={handleSaveRole} className="flex h-full flex-col">
            <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
              <h2 id="access-title" className="text-lg font-semibold">Modifier les accès</h2>
              <button
                type="button"
                onClick={closeEditRoleModal}
                disabled={savingRole}
                aria-label="Fermer"
                className="-mr-2 cursor-pointer rounded-md p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="break-words text-sm font-semibold">{editingUser.name}</p>
                  <p className="mt-1 break-all text-xs text-slate-500">{editingUser.email}</p>
                </div>
                <label className="flex w-full items-center gap-3 text-xs font-medium sm:w-auto">
                  Rôle
                  <select
                    value={selectedRole}
                    disabled={savingRole}
                    onChange={(e) => {
                      setSelectedRole(e.target.value);
                      applyRoleDefaults(e.target.value);
                    }}
                    className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-emerald-600"
                  >
                    {!["ORGANIZATION_ADMIN", "EMPLOYEE"].includes(selectedRole) && (
                      <option value={selectedRole}>{resolveRoleLabel(selectedRole)}</option>
                    )}
                    <option value="ORGANIZATION_ADMIN">Administrateur</option>
                    <option value="EMPLOYEE">Employé / Collaborateur</option>
                  </select>
                </label>
              </div>

              <fieldset disabled={savingRole} className="mt-6 min-w-0">
                <legend className="text-sm font-semibold">
                  Onglets autorisés
                  <span aria-live="polite" className="ml-2 text-xs font-normal text-slate-500">
                    {activeTabsCount} sur {AVAILABLE_TABS.length}
                  </span>
                </legend>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-200 pb-3 text-xs font-medium text-emerald-700">
                  <button type="button" className="cursor-pointer hover:underline" onClick={() => setAllTabs(true)}>Tout cocher</button>
                  <button type="button" className="cursor-pointer hover:underline" onClick={() => setAllTabs(false)}>Tout décocher</button>
                  <button type="button" className="cursor-pointer hover:underline" onClick={() => applyRoleDefaults(selectedRole)}>
                    Rétablir les accès du rôle
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-x-5 sm:grid-cols-2">
                  {AVAILABLE_TABS.map((tab) => (
                    <label
                      key={tab.key}
                      title={tab.description}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-[13px] text-slate-800 hover:bg-slate-50 focus-within:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedTabs[tab.key])}
                        onChange={() => toggleTab(tab.key)}
                        className="size-4 shrink-0 cursor-pointer accent-emerald-600"
                      />
                      {tab.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            <footer className="shrink-0 border-t border-slate-200 px-5 py-4 sm:px-7">
              {modalError && (
                <p role="alert" className="mb-3 flex items-center gap-2 text-xs text-red-700">
                  <AlertCircle className="size-4 shrink-0" />{modalError}
                </p>
              )}
              <div className="flex justify-end gap-3 text-sm font-medium">
                <button type="button" onClick={closeEditRoleModal} disabled={savingRole}
                  className="cursor-pointer rounded-md px-4 py-2 text-slate-600 hover:bg-slate-100">
                  Annuler
                </button>
                <button type="submit" disabled={savingRole || !selectedRole}
                  className="cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-50">
                  {savingRole ? "Enregistrement…" : "Enregistrer"}
                </button>
              </div>
            </footer>
          </form>
        </dialog>
      )}
    </div>
  );
}
