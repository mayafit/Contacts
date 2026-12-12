/**
 * @fileoverview Tests of the vacuum panel component (story 23.22): the rooms are keyboard-reachable
 * toggles that keep the order picked, "Clean N rooms" sends clean_segment in that order, controls
 * follow the entity's actions, errors and warnings show, and the map reloads only while it is live.
 * @module Contacts/home/__tests__/VacuumPanel.test
 */

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { VacuumPanel } from '../VacuumPanel';
import { translator } from '../strings';
import type { HomeDevice } from '../types';
import { makeState } from './fixtures';

const device = (
  sensors: Record<string, string> = {},
  attrs: Record<string, unknown> = {},
  state = 'docked',
): HomeDevice =>
  makeState({
    edit: (raw) => {
      const d = raw.find((x: any) => x.id === 'dev-vacuum');
      const vac = d.entities.find((e: any) => e.entityId === 'vacuum.dreame_x50');
      vac.state = state;
      vac.attributes = { ...vac.attributes, ...attrs };
      for (const [key, value] of Object.entries(sensors)) {
        d.entities.find((e: any) => e.key === key).state = value;
      }
    },
  }).devices.find((d) => d.id === 'dev-vacuum')!;

const mount = (
  d: HomeDevice,
  lang: 'en' | 'he' = 'en',
  run = jest.fn().mockResolvedValue(true),
) => {
  const entity = d.entities.find((e) => e.domain === 'vacuum')!;
  render(<VacuumPanel device={d} entity={entity} t={translator(lang)} busy={false} run={run} />);
  return run;
};

const mapSrc = (): string =>
  (screen.getByTestId('vacuum-map') as HTMLImageElement).getAttribute('src') ?? '';

describe('VacuumPanel', () => {
  it("shows the status, battery, charging and room of the docked Owner's device, and no error", () => {
    mount(device());
    const header = screen.getByTestId('vacuum-header');
    expect(header).toHaveTextContent('Battery');
    expect(header).toHaveTextContent('Sleeping');
    expect(header).toHaveTextContent('Fully charged');
    expect(header).toHaveTextContent('מסדרון');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('vacuum-progress')).toBeNull();
  });

  it('shows an error in the alert role, with the raw text when it is not known', () => {
    mount(device({ error: 'main_brush_tangled' }));
    expect(screen.getByRole('alert')).toHaveTextContent('main_brush_tangled');
  });

  it('shows the progress bar, area and time while cleaning', () => {
    mount(
      device(
        { cleaning_progress: '42', cleaned_area: '12.4', cleaning_time: '18' },
        {},
        'cleaning',
      ),
    );
    const p = screen.getByTestId('vacuum-progress');
    expect(within(p).getByRole('meter', { name: 'Cleaning progress' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    );
    expect(p).toHaveTextContent('12.4 m²');
    expect(p).toHaveTextContent('18 min');
  });

  it('shows drying and the minutes left while drying', () => {
    mount(device({ drying_progress: '60', drying_left: '25' }, { drying: true }));
    const p = screen.getByTestId('vacuum-progress');
    expect(p).toHaveTextContent('Drying the mop');
    expect(p).toHaveTextContent('25 min left');
  });

  it('shows the base station chips with ok and warn tones, in Hebrew too', () => {
    mount(
      device(
        { dirty_water_tank_status: 'not_installed' },
        { low_water_warning: 'Clean water tank is low' },
      ),
      'he',
    );
    const base = screen.getByTestId('vacuum-base');
    expect(base).toHaveTextContent('מיכל מים מלוכלכים');
    expect(base).toHaveTextContent('לא מותקן');
    const warn = base.querySelectorAll('li[data-tone="warn"]');
    expect(warn).toHaveLength(2);
    expect(base).toHaveTextContent('Clean water tank is low');
    expect(base.querySelector('li[data-tone="ok"]')).not.toBeNull();
  });

  it('lists the rooms as toggles with aria-pressed and the map name, and the clean button starts disabled', () => {
    mount(device());
    const rooms = screen.getByTestId('vacuum-rooms');
    expect(rooms).toHaveTextContent('קומה 1');
    const kitchen = within(rooms).getByRole('button', { name: /Kitchen/ });
    expect(kitchen).toHaveAttribute('aria-pressed', 'false');
    expect(within(rooms).getAllByRole('button', { pressed: false })).toHaveLength(7);
    expect(within(rooms).getByRole('button', { name: 'Clean 0 rooms' })).toBeDisabled();
  });

  it('sends clean_segment with the rooms in the order picked and clears the choice', async () => {
    const run = mount(device());
    const rooms = screen.getByTestId('vacuum-rooms');
    fireEvent.click(within(rooms).getByRole('button', { name: /Living Room/ }));
    fireEvent.click(within(rooms).getByRole('button', { name: /Kitchen/ }));
    fireEvent.click(within(rooms).getByRole('button', { name: /ממד/ }));
    expect(within(rooms).getByRole('button', { name: /Kitchen/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(rooms).getByRole('button', { name: /Kitchen/ }));
    fireEvent.click(within(rooms).getByRole('button', { name: /Kitchen/ }));
    await act(async () => {
      fireEvent.click(within(rooms).getByRole('button', { name: 'Clean 3 rooms' }));
    });
    expect(run).toHaveBeenCalledWith('clean_segment', { segments: [10, 2, 5] });
    expect(within(rooms).getByRole('button', { name: 'Clean 0 rooms' })).toBeDisabled();
  });

  it('keeps the choice when the action fails', async () => {
    const run = jest.fn().mockResolvedValue(false);
    mount(device(), 'en', run);
    const rooms = screen.getByTestId('vacuum-rooms');
    fireEvent.click(within(rooms).getByRole('button', { name: /Kitchen/ }));
    await act(async () => {
      fireEvent.click(within(rooms).getByRole('button', { name: 'Clean 1 room' }));
    });
    expect(within(rooms).getByRole('button', { name: /Kitchen/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('says the pick order in words for assistive technology', () => {
    mount(device());
    const rooms = screen.getByTestId('vacuum-rooms');
    fireEvent.click(within(rooms).getByRole('button', { name: /Kitchen/ }));
    fireEvent.click(within(rooms).getByRole('button', { name: /Living Room/ }));
    expect(within(rooms).getByRole('button', { name: /Living Room.*picked number 2/ })).toBeInTheDocument();
  });

  it('shows no rooms block and no buttons for a read-only vacuum', () => {
    const d = device();
    d.entities = d.entities.map((e) =>
      e.domain === 'vacuum' ? { ...e, actions: [], readOnly: true } : e,
    );
    mount(d);
    expect(screen.queryByTestId('vacuum-rooms')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start whole home' })).toBeNull();
    expect(screen.getByTestId('vacuum-header')).toBeInTheDocument();
  });

  it('runs start, pause, dock and locate', () => {
    const run = mount(device());
    fireEvent.click(screen.getByRole('button', { name: 'Start whole home' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Return to dock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Locate' }));
    expect(run.mock.calls.map((c) => c[0])).toEqual(['start', 'pause', 'return_to_base', 'locate']);
  });

  describe('the map', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('loads once while docked and does not reload', () => {
      mount(device());
      const first = mapSrc();
      expect(first).toContain('/api/home/v2/entities/camera.dreame_x50_map/image');
      act(() => {
        jest.advanceTimersByTime(60000);
      });
      expect(mapSrc()).toBe(first);
    });

    it('reloads every 15 seconds while cleaning, and stops when the panel is closed', () => {
      const entity = device({}, {}, 'cleaning');
      const d = entity;
      const e = d.entities.find((x) => x.domain === 'vacuum')!;
      const { unmount } = render(
        <VacuumPanel device={d} entity={e} t={translator('en')} busy={false} run={jest.fn()} />,
      );
      const first = mapSrc();
      act(() => {
        jest.advanceTimersByTime(14000);
      });
      expect(mapSrc()).toBe(first);
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(mapSrc()).not.toBe(first);
      const second = mapSrc();
      act(() => {
        jest.advanceTimersByTime(15000);
      });
      expect(mapSrc()).not.toBe(second);
      unmount();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('says so when the map cannot load', () => {
      mount(device());
      fireEvent.error(screen.getByTestId('vacuum-map'));
      expect(screen.getByText('The map is not available.')).toBeInTheDocument();
    });

    it('tries again at the next refresh after a failed load', () => {
      mount(device({}, {}, 'cleaning'));
      fireEvent.error(screen.getByTestId('vacuum-map'));
      expect(screen.queryByTestId('vacuum-map')).toBeNull();
      act(() => {
        jest.advanceTimersByTime(15000);
      });
      expect(screen.getByTestId('vacuum-map')).toBeInTheDocument();
      expect(screen.queryByText('The map is not available.')).toBeNull();
    });
  });
});
