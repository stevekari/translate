import { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  FAMILY_ROLES,
  getFamilyProfiles,
  saveFriendFamilyProfile,
  getFamilyGroups,
  addFamilyGroup,
  getDaysUntilBirthday,
  getFamilyAnnouncements,
  saveFamilyAnnouncement,
} from '../utils/familyProfiles';
import { sendMessageRest } from '../api/conversationApi';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';

export default function FamilyHubModal({
  isOpen,
  onClose,
  conversations = [],
  onStartCall,
  onOpenChat,
}) {
  const [activeTab, setActiveTab] = useState('family'); // 'family' | 'birthdays' | 'announcements'
  const [selectedGroupId, setSelectedGroupId] = useState('all');
  const [profiles, setProfiles] = useState(() => getFamilyProfiles());
  const [groups, setGroups] = useState(() => getFamilyGroups());
  const [newGroupName, setNewGroupName] = useState('');
  const [showAddMember, setShowAddMember] = useState(false);

  // Announcements state
  const [announcements, setAnnouncements] = useState(() => getFamilyAnnouncements());
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annGroupId, setAnnGroupId] = useState('all');
  const [sendingAnn, setSendingAnn] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState('');

  const acceptedContacts = useMemo(() => {
    return (Array.isArray(conversations) ? conversations : [])
      .filter((c) => c?.status === 'ACCEPTED' && c?.otherUser)
      .map((c) => {
        const friend = c.otherUser;
        const fId = String(friend.id || friend.userId);
        const profile = profiles[fId] || null;
        const birthdayStr = profile?.birthday || friend?.birthDate || '';
        const daysUntilBday = getDaysUntilBirthday(birthdayStr);
        return {
          conversationId: c.conversationId,
          friend,
          friendId: fId,
          displayName: friend.displayName || friend.username || 'Family Member',
          profile,
          isFamily: Boolean(profile && profile.roleId && profile.roleId !== 'friend'),
          birthdayStr,
          daysUntilBday,
        };
      });
  }, [conversations, profiles]);

  const familyMembers = useMemo(() => {
    return acceptedContacts.filter((item) => {
      if (!item.isFamily) return false;
      if (selectedGroupId === 'all') return true;
      return (item.profile?.familyGroupId || 'spain-ghana') === selectedGroupId;
    });
  }, [acceptedContacts, selectedGroupId]);

  const upcomingBirthdays = useMemo(() => {
    return acceptedContacts
      .filter((item) => item.isFamily || item.daysUntilBday !== null)
      .sort((a, b) => {
        if (a.daysUntilBday === null && b.daysUntilBday === null) return 0;
        if (a.daysUntilBday === null) return 1;
        if (b.daysUntilBday === null) return -1;
        return a.daysUntilBday - b.daysUntilBday;
      });
  }, [acceptedContacts]);

  if (!isOpen) return null;

  const showToast = (msg) => {
    setStatusFeedback(msg);
    window.setTimeout(() => setStatusFeedback(''), 3500);
  };

  const handleAssignRole = (contact, roleId, groupOverride = null) => {
    const roleObj = FAMILY_ROLES.find((r) => r.id === roleId) || FAMILY_ROLES[0];
    saveFriendFamilyProfile(contact.friendId, {
      roleId: roleObj.id,
      roleLabel: roleObj.label,
      roleIcon: roleObj.icon,
      isFamilyMember: roleObj.id !== 'friend',
      familyGroupId: groupOverride || (selectedGroupId !== 'all' ? selectedGroupId : 'spain-ghana'),
      formalityTone: roleObj.tone,
    });
    setProfiles(getFamilyProfiles());
    showToast(`${contact.displayName} saved as ${roleObj.label}`);
  };

  const handleUpdateBirthday = (contact, dateValue) => {
    saveFriendFamilyProfile(contact.friendId, {
      roleId: contact.profile?.roleId || 'sibling',
      roleLabel: contact.profile?.roleLabel || 'Family',
      roleIcon: contact.profile?.roleIcon || 'fa-solid fa-people-roof',
      isFamilyMember: true,
      birthday: dateValue,
    });
    setProfiles(getFamilyProfiles());
    showToast(`Birthday reminder updated for ${contact.displayName}`);
  };

  const handleCreateGroup = (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    const next = addFamilyGroup(newGroupName.trim(), '👨‍👩‍👧‍👦');
    setGroups(next);
    setNewGroupName('');
    showToast('Family group created!');
  };

  const handleSendBirthdayBlessing = async (contact) => {
    const blessing = JSON.stringify({
      type: 'text',
      text: `🎂🎉 Happy Birthday ${contact.displayName}! Wishing you long life, good health, and blessings! (¡Feliz cumpleaños! • Afehyia pa!)`,
    });
    try {
      await sendMessageRest(contact.conversationId, blessing);
      showToast(`Birthday blessing sent to ${contact.displayName}!`);
    } catch {
      showToast('Could not send message right now.');
    }
  };

  const handleBroadcastAnnouncement = async (e) => {
    e.preventDefault();
    const cleanBody = annMessage.trim();
    if (!cleanBody) return;

    const targets = acceptedContacts.filter((item) => {
      if (!item.isFamily) return false;
      if (annGroupId === 'all') return true;
      return (item.profile?.familyGroupId || 'spain-ghana') === annGroupId;
    });

    setSendingAnn(true);
    try {
      const heading = annTitle.trim() || 'Family Announcement';
      const payload = JSON.stringify({
        type: 'text',
        text: `📢 ${heading}\n${cleanBody}`,
      });
      await Promise.allSettled(
        targets.map((t) => sendMessageRest(t.conversationId, payload))
      );
      const grpObj = groups.find((g) => g.id === annGroupId);
      const updated = saveFamilyAnnouncement({
        title: heading,
        message: cleanBody,
        groupId: annGroupId,
        groupName: grpObj ? grpObj.name : 'All Family',
        recipientsCount: targets.length,
      });
      setAnnouncements(updated);
      setAnnTitle('');
      setAnnMessage('');
      showToast(
        targets.length > 0
          ? `Announcement delivered to ${targets.length} family chat(s)!`
          : 'Announcement posted to Family Board (add family members to broadcast to chats)!'
      );
    } finally {
      setSendingAnn(false);
    }
  };

  const modalNode = (
    <div className="unique-modal-backdrop family-hub-backdrop" onClick={onClose}>
      <div className="unique-modal-card family-hub-card" onClick={(e) => e.stopPropagation()}>
        <div className="unique-modal-header">
          <div className="unique-modal-title-row">
            <span className="unique-icon-badge family-badge">
              <i className="fa-solid fa-people-roof" />
            </span>
            <div>
              <h2 className="unique-modal-title">Family Connection Hub</h2>
              <p className="unique-modal-sub">One-touch voice &amp; video calls, family groups, birthdays &amp; announcements</p>
            </div>
          </div>
          <button type="button" className="unique-modal-close" onClick={onClose} aria-label="Close Family Hub">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="family-hub-tabs">
          <button
            type="button"
            className={`family-hub-tab ${activeTab === 'family' ? 'active' : ''}`}
            onClick={() => setActiveTab('family')}
          >
            <i className="fa-solid fa-phone-volume" /> Family &amp; Calls
          </button>
          <button
            type="button"
            className={`family-hub-tab ${activeTab === 'birthdays' ? 'active' : ''}`}
            onClick={() => setActiveTab('birthdays')}
          >
            <i className="fa-solid fa-cake-candles" /> Birthdays
          </button>
          <button
            type="button"
            className={`family-hub-tab ${activeTab === 'announcements' ? 'active' : ''}`}
            onClick={() => setActiveTab('announcements')}
          >
            <i className="fa-solid fa-bullhorn" /> Announcements
          </button>
        </div>

        {statusFeedback && <div className="family-hub-toast">{statusFeedback}</div>}

        <div className="family-hub-body">
          {/* TAB 1: FAMILY GROUPS & ONE-TOUCH CALLING */}
          {activeTab === 'family' && (
            <>
              <div className="family-groups-strip">
                <button
                  type="button"
                  className={`family-group-chip ${selectedGroupId === 'all' ? 'active' : ''}`}
                  onClick={() => setSelectedGroupId('all')}
                >
                  👨‍👩‍👧‍👦 All Family ({acceptedContacts.filter((c) => c.isFamily).length})
                </button>
                {groups.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    className={`family-group-chip ${selectedGroupId === grp.id ? 'active' : ''}`}
                    onClick={() => setSelectedGroupId(grp.id)}
                  >
                    {grp.emoji} {grp.name}
                  </button>
                ))}
                <button
                  type="button"
                  className="family-group-chip add-chip"
                  onClick={() => setShowAddMember((prev) => !prev)}
                >
                  <i className="fa-solid fa-user-plus" /> {showAddMember ? 'Done' : 'Add Family'}
                </button>
              </div>

              <form onSubmit={handleCreateGroup} className="family-new-group-row">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Create new family group (e.g. Accra Home, Madrid Family)..."
                  className="role-note-input"
                />
                <button type="submit" className="family-small-action-btn" disabled={!newGroupName.trim()}>
                  + Group
                </button>
              </form>

              {showAddMember && (
                <div className="family-add-picker-box">
                  <div className="role-section-label">Tap a role to add a contact to your Family Circle:</div>
                  {acceptedContacts.length === 0 ? (
                    <p className="family-empty-hint">Accept a friend request first to add them to your family circle.</p>
                  ) : (
                    acceptedContacts.map((contact) => (
                      <div key={contact.friendId} className="family-assign-row">
                        <span className="family-assign-name">{contact.displayName}</span>
                        <div className="family-quick-role-pills">
                          {['mother', 'father', 'grandmother', 'sibling', 'partner'].map((rId) => {
                            const rObj = FAMILY_ROLES.find((r) => r.id === rId);
                            const isCurrent = contact.profile?.roleId === rId;
                            return (
                              <button
                                key={rId}
                                type="button"
                                className={`family-role-mini-btn ${isCurrent ? 'active' : ''}`}
                                onClick={() => handleAssignRole(contact, rId)}
                              >
                                {rObj?.label.split(' ')[0]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {familyMembers.length === 0 ? (
                <div className="family-empty-card">
                  <i className="fa-solid fa-people-roof" />
                  <h4>Your Family Circle</h4>
                  <p>Add your parents, grandparents, or siblings for big one-touch voice &amp; video call buttons, photo sharing, and birthday reminders.</p>
                  <button
                    type="button"
                    className="role-save-btn"
                    onClick={() => setShowAddMember(true)}
                  >
                    <i className="fa-solid fa-user-plus" /> Choose Family Members
                  </button>
                </div>
              ) : (
                <div className="family-members-list">
                  {familyMembers.map((member) => (
                    <div key={member.friendId} className="family-member-card">
                      <div className="family-member-info">
                        <img
                          src={resolveAvatarUrl(member.friend.avatarUrl, member.displayName)}
                          alt={member.displayName}
                          className="family-member-avatar"
                          onError={(e) => handleAvatarError(e, member.displayName)}
                        />
                        <div className="family-member-meta">
                          <strong>{member.displayName}</strong>
                          <span className="family-member-role-tag">
                            <i className={member.profile?.roleIcon || 'fa-solid fa-heart'} />{' '}
                            {member.profile?.roleLabel || 'Family'}
                            {member.daysUntilBday !== null && member.daysUntilBday <= 14 && (
                              <em className="family-bday-soon-badge">
                                {member.daysUntilBday === 0 ? ' • 🎂 Today!' : ` • 🎂 ${member.daysUntilBday}d`}
                              </em>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Parent-Friendly Big One-Touch Call & Photo/Voice Chat Actions */}
                      <div className="family-member-actions">
                        <button
                          type="button"
                          className="family-call-btn voice"
                          onClick={() => {
                            onClose();
                            onStartCall?.(member.friend, 'voice', member.conversationId);
                          }}
                          title={`One-touch voice call ${member.displayName}`}
                        >
                          <i className="fa-solid fa-phone" />
                          <span>Voice</span>
                        </button>

                        <button
                          type="button"
                          className="family-call-btn video"
                          onClick={() => {
                            onClose();
                            onStartCall?.(member.friend, 'video', member.conversationId);
                          }}
                          title={`Live video call ${member.displayName}`}
                        >
                          <i className="fa-solid fa-video" />
                          <span>Video</span>
                        </button>

                        <button
                          type="button"
                          className="family-call-btn chat"
                          onClick={() => {
                            onClose();
                            onOpenChat?.(member.friend, member.conversationId);
                          }}
                          title="Share voice notes, photos & videos"
                        >
                          <i className="fa-solid fa-camera" />
                          <span>Share</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 2: BIRTHDAY REMINDERS */}
          {activeTab === 'birthdays' && (
            <div className="family-birthdays-section">
              <p className="family-section-intro">
                Never miss a parent, child, or sibling&apos;s birthday across countries. Set dates below and send multilingual blessings in one tap.
              </p>
              {upcomingBirthdays.length === 0 ? (
                <p className="family-empty-hint">Add family members in the Family tab first to track their birthdays.</p>
              ) : (
                upcomingBirthdays.map((item) => (
                  <div key={item.friendId} className="family-bday-row">
                    <div className="family-bday-person">
                      <strong>{item.displayName}</strong>
                      <span>
                        {item.daysUntilBday === 0
                          ? '🎂 Birthday is TODAY!'
                          : item.daysUntilBday !== null
                          ? `🎂 In ${item.daysUntilBday} day${item.daysUntilBday === 1 ? '' : 's'}`
                          : 'No birthday date set yet'}
                      </span>
                    </div>
                    <div className="family-bday-controls">
                      <input
                        type="date"
                        value={item.birthdayStr}
                        onChange={(e) => handleUpdateBirthday(item, e.target.value)}
                        className="family-date-input"
                      />
                      <button
                        type="button"
                        className="family-small-action-btn"
                        onClick={() => handleSendBirthdayBlessing(item)}
                        title="Send Birthday Blessing in EN / ES / Twi"
                      >
                        🎉 Bless
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: FAMILY ANNOUNCEMENTS */}
          {activeTab === 'announcements' && (
            <div className="family-announcements-section">
              <form onSubmit={handleBroadcastAnnouncement} className="family-ann-form">
                <div className="family-two-col-fields">
                  <input
                    type="text"
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder="Title (e.g. Sunday Family Call, Safe Arrival)"
                    className="role-note-input"
                  />
                  <select
                    value={annGroupId}
                    onChange={(e) => setAnnGroupId(e.target.value)}
                    className="role-note-input"
                  >
                    <option value="all">👨‍👩‍👧‍👦 Send to All Family</option>
                    {groups.map((grp) => (
                      <option key={grp.id} value={grp.id}>
                        {grp.emoji} {grp.name}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="Write a family announcement to share with everyone in your family group..."
                  className="role-note-input family-ann-textarea"
                />
                <button type="submit" className="role-save-btn" disabled={sendingAnn || !annMessage.trim()}>
                  <i className="fa-solid fa-paper-plane" />
                  <span>{sendingAnn ? 'Sending to Family...' : 'Post & Send Family Announcement'}</span>
                </button>
              </form>

              <div className="family-ann-history">
                {announcements.map((ann) => (
                  <div key={ann.id} className="family-ann-card">
                    <div className="family-ann-card-head">
                      <strong>📢 {ann.title}</strong>
                      <span>{ann.groupName}</span>
                    </div>
                    <p>{ann.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
