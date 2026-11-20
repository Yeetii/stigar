import { describe, expect, it } from 'vitest';
import { displayNameFor, filterAndSortUsers, type AdminUserListItem } from './admin-users';

const users: AdminUserListItem[] = [
    {
        userId: 'u1',
        username: 'alice',
        firstName: 'Alice',
        lastName: 'Andersson',
        activityCount: 12,
        lastLoggedInAtUtc: '2026-11-19T10:00:00Z',
    },
    {
        userId: 'u2',
        username: 'bob',
        firstName: 'Bob',
        lastName: 'Berg',
        activityCount: 40,
        lastLoggedInAtUtc: '2026-11-01T10:00:00Z',
    },
    {
        userId: 'u3',
        username: 'carol',
        firstName: 'Carol',
        lastName: 'Nilsson',
        activityCount: 25,
        lastLoggedInAtUtc: null,
    },
    {
        userId: 'u4',
        username: null,
        firstName: null,
        lastName: null,
        activityCount: 5,
        lastLoggedInAtUtc: '2026-11-20T08:00:00Z',
    },
];

describe('displayNameFor', () => {
    it('falls back through username, full name and userId', () => {
        expect(displayNameFor(users[0])).toBe('alice');
        expect(displayNameFor(users[3])).toBe('u4');
        expect(displayNameFor({ ...users[0], username: null })).toBe('Alice Andersson');
    });
});

describe('filterAndSortUsers', () => {
    it('sorts by last login with users that never logged in last', () => {
        const result = filterAndSortUsers(users, '', 'lastLogin');

        expect(result.map((user) => user.userId)).toEqual(['u4', 'u1', 'u2', 'u3']);
    });

    it('sorts by activity count descending', () => {
        const result = filterAndSortUsers(users, '', 'activityCount');

        expect(result.map((user) => user.userId)).toEqual(['u2', 'u3', 'u1', 'u4']);
    });

    it.each([
        ['ALICE', 'u1'],
        ['nilsson', 'u3'],
        ['u2', 'u2'],
    ])('matches search %s against name and userId', (search, expectedUserId) => {
        expect(filterAndSortUsers(users, search, 'lastLogin').map((user) => user.userId)).toEqual([
            expectedUserId,
        ]);
    });

    it('returns an empty list when nothing matches', () => {
        expect(filterAndSortUsers(users, 'nobody', 'activityCount')).toEqual([]);
    });

    it('does not mutate the source list', () => {
        const original = users.map((user) => user.userId);
        filterAndSortUsers(users, '', 'activityCount');

        expect(users.map((user) => user.userId)).toEqual(original);
    });
});
