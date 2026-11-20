export type AdminUserListItem = {
    userId: string;
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    activityCount: number;
    lastLoggedInAtUtc: string | null;
};

export type AdminUserSort = 'lastLogin' | 'activityCount';

type UserIdentity = Pick<AdminUserListItem, 'userId' | 'username' | 'firstName' | 'lastName'>;

export function displayNameFor(user: UserIdentity): string {
    return (
        user.username ?? ([user.firstName, user.lastName].filter(Boolean).join(' ') || user.userId)
    );
}

const MIN_TIME = Number.MIN_SAFE_INTEGER;

function loginTimestamp(value: string | null): number {
    if (!value) {
        return MIN_TIME;
    }

    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : MIN_TIME;
}

/** Search across every identifying field, then apply the chosen sort. */
export function filterAndSortUsers(
    users: AdminUserListItem[],
    search: string,
    sort: AdminUserSort
): AdminUserListItem[] {
    const query = search.trim().toLowerCase();
    const matches = query
        ? users.filter((user) =>
              [user.username, user.firstName, user.lastName, user.userId]
                  .filter(Boolean)
                  .some((value) => String(value).toLowerCase().includes(query))
          )
        : [...users];

    return matches.sort((a, b) => {
        const byLogin = loginTimestamp(b.lastLoggedInAtUtc) - loginTimestamp(a.lastLoggedInAtUtc);
        const byActivity = b.activityCount - a.activityCount;

        if (sort === 'activityCount') {
            if (byActivity !== 0) {
                return byActivity;
            }
            if (byLogin !== 0) {
                return byLogin;
            }
        } else {
            if (byLogin !== 0) {
                return byLogin;
            }
            if (byActivity !== 0) {
                return byActivity;
            }
        }

        return (
            displayNameFor(a).localeCompare(displayNameFor(b)) || a.userId.localeCompare(b.userId)
        );
    });
}
