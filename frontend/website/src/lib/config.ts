import { dev } from '$app/environment';

export const config = {
    apiUrl: dev ? 'http://localhost:7071/api/' : 'https://geo-api.erikmagnusson.com/api/',
    callBackUri: dev ? 'http://localhost:5173/' : 'https://adventureplanner.erikmagnusson.com/',
    callBackUriAuth: dev
        ? 'http://localhost:5173/authenticate'
        : 'https://adventureplanner.erikmagnusson.com/authenticate',
    stravaClientId: '26280',
};
