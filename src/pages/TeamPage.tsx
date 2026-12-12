import React, { useMemo, useState } from 'react';
import { Code2, Plus, Shield, UserCheck, UserX, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { TeamMember, UserRole } from '../../shared/types';
import { TeamLoadingScene } from '../components/LoadingScenes';
import { PageVisualBanner } from '../components/VisualAssets';
import { SearchInput } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime, scoreColorClasses } from '../utils/formatters';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';

const AVATAR_TONES: Record<TeamMember['avatarTone'], string> = {
  blue: 'bg-blue-100 text-blue-700',
  rose: 'bg-red-100 text-red-700',
  amber: 'bg-amber-100 text-amber-800',
  teal: 'bg-teal-100 text-teal-800',
  slate: 'bg-slate-200 text-slate-800',
};

export const TeamPage: React.FC = () => {
  const {
    teamMembers,
    auditLogs,
    currentRole,
    workspaceHydrating,
    inviteTeamMember,
    updateTeamMemberRole,
    toggleTeamMemberStatus,
    openDeveloperProfile,
  } = useApp();

  const [tab, setTab] = useState<'members' | 'activity'>('members');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [inviteOpen, setInviteOpen] = useState(false);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('Developer');
  const [inviteError, setInviteError] = useState('');

  const isAdmin = currentRole === 'Admin';

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teamMembers.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !m.email.toLowerCase().includes(q) &&
        !m.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [teamMembers, search, roleFilter]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
      setInviteError('Enter a valid full name and organization email address.');
      return;
    }
    setInviteError('');
    await inviteTeamMember({ name: inviteName, email: inviteEmail, role: inviteRole });
    setInviteName('');
    setInviteEmail('');
    setInviteRole('Developer');
    setInviteOpen(false);
  };

  if (workspaceHydrating && teamMembers.length === 0) {
    return <TeamLoadingScene />;
  }

  return (
    <div className="space-y-5">
      <PageVisualBanner
        visual="integrationsBridge"
        alt="Organization team access and review collaboration pipeline illustration"
        eyebrow="Organization Access"
        title="Team & Developers"
        description="Manage organization members, RBAC permissions, and review activity"
        actions={
          <button
            type="button"
            disabled={!isAdmin}
            title={isAdmin ? 'Invite a new member' : 'Only Admins can invite team members'}
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Invite Member
          </button>
        }
      />

      {!isAdmin && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-700 shrink-0" />
          Viewing as <strong className="font-semibold">{currentRole}</strong>. Role management and invitations are restricted to Admins.
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-6 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setTab('members')}
          className={`relative pb-3 text-sm font-semibold transition-colors ${
            tab === 'members'
              ? 'text-blue-600'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Members ({teamMembers.length})
          {tab === 'members' && (
            <motion.span
              layoutId="team-active-tab"
              transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
              className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 rounded-full"
            />
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('activity')}
          className={`relative pb-3 text-sm font-semibold transition-colors ${
            tab === 'activity'
              ? 'text-blue-600'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Activity & Audit Log ({auditLogs.length})
          {tab === 'activity' && (
            <motion.span
              layoutId="team-active-tab"
              transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
              className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 rounded-full"
            />
          )}
        </button>
      </div>

      {tab === 'members' ? (
        <>
          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search members by name, email, or role..."
              ariaLabel="Search team members"
              className="flex-1 max-w-md"
            />
            <select
              aria-label="Filter members by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">All Roles</option>
              <option value="Admin">Admin</option>
              <option value="Tech Lead">Tech Lead</option>
              <option value="Reviewer">Reviewer</option>
              <option value="Developer">Developer</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4 text-right">PRs Reviewed</th>
                    <th className="py-3 px-4 text-right">Findings Raised</th>
                    <th className="py-3 px-4 text-center">Avg. Score</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredMembers.map((m) => (
                    <tr
                      key={m.id}
                      className={`hover:bg-slate-50/70 ${m.status === 'inactive' ? 'opacity-55' : ''}`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${AVATAR_TONES[m.avatarTone]}`}
                          >
                            {m.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{m.name}</p>
                            <p className="text-xs text-slate-500 truncate">{m.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {isAdmin ? (
                          <select
                            aria-label={`Change role for ${m.name}`}
                            value={m.role}
                            onChange={(e) => void updateTeamMemberRole(m.id, e.target.value as UserRole)}
                            className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-800"
                          >
                            <option value="Admin">Admin</option>
                            <option value="Tech Lead">Tech Lead</option>
                            <option value="Reviewer">Reviewer</option>
                            <option value="Developer">Developer</option>
                          </select>
                        ) : (
                          <span className="text-xs font-medium text-slate-700">{m.role}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {m.prsReviewed}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {m.findingsRaised}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${scoreColorClasses(
                            m.avgScore || 85,
                          )}`}
                        >
                          {m.avgScore || '—'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatRelativeTime(m.lastActivity)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openDeveloperProfile(m.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md whitespace-nowrap"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            Code Profile
                          </button>
                          <button
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => void toggleTeamMemberStatus(m.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md disabled:opacity-30"
                          >
                            {m.status === 'active' ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-red-600" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                Activate
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                    {log.action}
                  </span>
                  <span className="text-sm font-semibold text-slate-900">{log.actorName}</span>
                  <span className="text-xs text-slate-500">({log.actorRole})</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">{log.details}</p>
              </div>
              <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                {formatRelativeTime(log.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Invite Member Modal */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-member-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 id="invite-member-title" className="text-base font-bold text-slate-900">
                Invite Team Member
              </h2>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleInvite} className="space-y-4">
              <div>
                <label htmlFor="invite-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  id="invite-name"
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Rohan Mehta"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="invite-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Work Email
                </label>
                <input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="rohan@techplatform.io"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="invite-role" className="block text-xs font-semibold text-slate-700 mb-1">
                  RBAC Role
                </label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="Developer">Developer</option>
                  <option value="Reviewer">Reviewer</option>
                  <option value="Tech Lead">Tech Lead</option>
                  <option value="Admin">Admin</option>
                </select>
              </div>
              {inviteError && <p className="text-xs text-red-600">{inviteError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  Send Invitation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
