import { describe, expect, it } from 'vitest'
import { routeForHost, type HostRouteInput } from '../host-routing'

const base: HostRouteInput = {
    host: 'qissah.id',
    pathname: '/',
    search: '',
    marketingHost: 'qissah.id',
    appOrigin: 'https://app.qissah.id',
}

describe('routeForHost', () => {
    it('changes nothing when no marketing host is configured', () => {
        for (const host of ['qissah.id', 'app.qissah.id', 'localhost:3000']) {
            for (const pathname of ['/', '/login', '/dashboard']) {
                expect(routeForHost({ ...base, host, pathname, marketingHost: undefined })).toEqual({ action: 'pass' })
                expect(routeForHost({ ...base, host, pathname, marketingHost: '  ' })).toEqual({ action: 'pass' })
            }
        }
    })

    it('serves the landing page and robots.txt on the marketing host', () => {
        expect(routeForHost(base)).toEqual({ action: 'serve' })
        expect(routeForHost({ ...base, pathname: '/robots.txt' })).toEqual({ action: 'serve' })
        expect(routeForHost({ ...base, search: '?utm_source=ig' })).toEqual({ action: 'serve' })
    })

    it('matches the host whatever its case, port or trailing dot', () => {
        for (const host of ['QISSAH.ID', 'qissah.id:443', 'qissah.id.']) {
            expect(routeForHost({ ...base, host })).toEqual({ action: 'serve' })
        }
        expect(routeForHost({ ...base, marketingHost: ' Qissah.ID ' })).toEqual({ action: 'serve' })
    })

    it('sends every app path on the marketing host to the app origin', () => {
        for (const pathname of ['/login', '/dashboard/chats', '/auth/confirm', '/sw.js', '/manifest.webmanifest']) {
            expect(routeForHost({ ...base, pathname, search: '?a=1' })).toEqual({
                action: 'redirect',
                location: `https://app.qissah.id${pathname}?a=1`,
                status: 307,
            })
        }
    })

    it('tolerates a trailing slash on the app origin', () => {
        expect(routeForHost({ ...base, pathname: '/login', appOrigin: 'https://app.qissah.id/' })).toEqual({
            action: 'redirect',
            location: 'https://app.qissah.id/login',
            status: 307,
        })
    })

    it('never redirects when the app origin is missing, unusable or is the marketing host', () => {
        for (const appOrigin of [undefined, '', 'not a url', 'https://qissah.id', 'https://QISSAH.id/']) {
            expect(routeForHost({ ...base, pathname: '/login', appOrigin })).toEqual({ action: 'pass' })
        }
    })

    it('redirects www to the apex permanently, keeping path and query', () => {
        expect(routeForHost({ ...base, host: 'www.qissah.id', pathname: '/x', search: '?y=1' })).toEqual({
            action: 'redirect',
            location: 'https://qissah.id/x?y=1',
            status: 308,
        })
    })

    it('sends the root of the app host to login and leaves its other paths alone', () => {
        expect(routeForHost({ ...base, host: 'app.qissah.id' })).toEqual({
            action: 'redirect',
            location: '/login',
            status: 307,
        })
        for (const pathname of ['/login', '/dashboard', '/auth/confirm']) {
            expect(routeForHost({ ...base, host: 'app.qissah.id', pathname })).toEqual({ action: 'pass' })
        }
    })

    it('treats a missing host as the app, not as the marketing site', () => {
        expect(routeForHost({ ...base, host: null, pathname: '/dashboard' })).toEqual({ action: 'pass' })
        expect(routeForHost({ ...base, host: undefined })).toEqual({
            action: 'redirect',
            location: '/login',
            status: 307,
        })
    })
})
