import { buildGPX, type GPXFile } from 'gpx';
import { config } from '#lib/config.js';
import { apiFetch } from '#lib/logic/session-auth.js';

const GARMIN_DEVICE_ID = 3616062752;

export function isGarminAllowedUser(userId: string | null | undefined): boolean {
    return !!userId && config.garminAllowedUserIds.includes(userId);
}

type GarminCourseId = number | string;

export function deleteGarminCourse(courseId: string) {
    apiFetch(`${config.apiUrl}garmin/courses/${courseId}`, {
        method: 'DELETE',
    }).catch(() => {});
}

export async function syncGarminCourse(file: GPXFile, exportFile: GPXFile) {
    const name = file.metadata.name ?? 'Route';
    const existingCourseId = file._data?.garminCourseId;
    const safeName = name.replace(/[/\\?%*:|"<>]/g, '-');
    const url = existingCourseId
        ? new URL(`${config.apiUrl}garmin/courses/${existingCourseId}`)
        : new URL(`${config.apiUrl}garmin/courses`);
    url.searchParams.set('filename', `${safeName}.gpx`);

    const response = await apiFetch(url.toString(), {
        method: existingCourseId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/gpx+xml' },
        body: buildGPX(exportFile, []),
    });

    if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
    }

    if (existingCourseId) {
        return existingCourseId;
    }

    const responseData = await response.json().catch(() => null);
    return responseData?.courseId ?? responseData?.course?.courseId ?? null;
}

export async function sendGarminDeviceMessage(courseId: GarminCourseId, courseName: string) {
    const numericCourseId = Number(courseId);
    const response = await apiFetch(`${config.apiUrl}garmin/device-messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
            {
                deviceId: GARMIN_DEVICE_ID,
                messageUrl: `course-service/course/fit/${courseId}/${GARMIN_DEVICE_ID}?elevation=true`,
                messageType: 'courses',
                messageName: courseName,
                groupName: null,
                priority: 0,
                fileType: 'FIT',
                metaDataId: Number.isFinite(numericCourseId) ? numericCourseId : courseId,
            },
        ]),
    });

    if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
    }
}
