import { selection } from '#lib/logic/selection.js';
import { fileStateCollection } from '#lib/logic/file-state.js';
import { buildFileForExport, getFileExportPath, library } from '#lib/logic/library.js';
import { settings } from '#lib/logic/settings.js';
import { buildGPX, type GPXFile } from 'gpx';
import JSZip from 'jszip';
import { get } from 'svelte/store';

export enum ExportState {
    NONE,
    SELECTION,
    ALL,
}
export const exportState = $state({
    current: ExportState.NONE,
});

function saveBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

async function exportFiles(fileIds: string[], exclude: string[]) {
    if (fileIds.length > 1) {
        await exportFilesAsZip(fileIds, exclude);
    } else {
        const firstFileId = fileIds.at(0);
        if (firstFileId != null) {
            const file = fileStateCollection.getFile(firstFileId);
            if (file) {
                exportFile(firstFileId, file, exclude);
            }
        }
    }
}

export async function exportSelectedFiles(exclude: string[]) {
    const fileIds: string[] = [];
    selection.applyToOrderedSelectedItemsFromFile(async (fileId, _level, _items) => {
        fileIds.push(fileId);
    });
    await exportFiles(fileIds, exclude);
}

export async function exportAllFiles(exclude: string[]) {
    await exportFiles(get(settings.fileOrder), exclude);
}

function exportFile(fileId: string, file: GPXFile, exclude: string[]) {
    const exportFile = buildFileForExport(fileId, file);
    const blob = new Blob([buildGPX(exportFile, exclude)], { type: 'application/gpx+xml' });
    saveBlob(blob, `${file.metadata.name}.gpx`);
}

async function exportFilesAsZip(fileIds: string[], exclude: string[]) {
    const zip = new JSZip();
    const libraryState = get(library);
    for (const fileId of fileIds) {
        const file = fileStateCollection.getFile(fileId);
        if (file) {
            const gpx = buildGPX(buildFileForExport(fileId, file), exclude);
            const folderPath = getFileExportPath(libraryState, fileId);
            let filename = file.metadata.name;
            let zipPath = [...folderPath, `${filename}.gpx`].join('/');
            for (let i = 1; zip.files[zipPath]; i++) {
                filename = file.metadata.name + `-${i}`;
                zipPath = [...folderPath, `${filename}.gpx`].join('/');
            }
            zip.file(zipPath, gpx);
        }
    }
    if (Object.keys(zip.files).length > 0) {
        const blob = await zip.generateAsync({ type: 'blob' });
        saveBlob(blob, 'gpx-files.zip');
    }
}
