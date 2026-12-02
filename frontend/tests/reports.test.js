/** @jest-environment jsdom */

const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'reports.html'), 'utf8');
const sample = {
  periods: [
    { label: 'Mon', usage: { reservations: 3 }, revenue: { amount: 12.5 }, violations: { total: 1 } }
  ]
};

const emptyReport = {
  periods: [
    { label: 'Mon', usage: { reservations: 0 }, revenue: { amount: 0 }, violations: { total: 0 } }
  ]
};
const element = id => document.getElementById(id);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function changeRange(value) {
  element('report-range').value = value;
  element('report-range').dispatchEvent(new Event('change'));
}

beforeEach(() => {
  jest.resetModules();
  document.documentElement.innerHTML = html;
  localStorage.setItem('token', 'admin-token');
  global.whereToGo = jest.fn(() => null);
  global.requireRole = jest.fn();
  global.getFromApi = jest.fn().mockResolvedValue(sample);
  global.Chart = jest.fn(() => ({ destroy: jest.fn() }));
});

afterEach(() => {
  localStorage.clear();
  delete global.whereToGo;
  delete global.requireRole;
  delete global.getFromApi;
  delete global.Chart;
});

test('only administrators load report data', () => {
  whereToGo.mockReturnValue('dashboard.html');
  require('../js/reports');

  expect(requireRole).toHaveBeenCalledWith('admin');
  expect(getFromApi).not.toHaveBeenCalled();
});

test('loads a daily report and uses API values in the charts and table', async () => {
  require('../js/reports');
  await settle();

  expect(getFromApi).toHaveBeenCalledWith('/reports?range=daily', 'admin-token');
  expect(Chart.mock.calls.map(([, config]) => config.data.datasets[0].data)).toEqual([[3], [12.5], [1]]);
  expect([...element('report-rows').rows[0].cells].map(cell => cell.textContent)).toEqual(['Mon', '3', '€12.50', '1']);
});

test('changing the range clears previous results and shows an empty period', async () => {
  require('../js/reports');
  await settle();
  const previousCharts = Chart.mock.results.map(result => result.value);

  getFromApi.mockResolvedValue(emptyReport);
  changeRange('weekly');
  await settle();

  expect(getFromApi).toHaveBeenLastCalledWith('/reports?range=weekly', 'admin-token');
  previousCharts.forEach(chart => expect(chart.destroy).toHaveBeenCalledTimes(1));
  expect(element('report-results').hidden).toBe(true);
  expect(element('report-status').textContent).toBe('No data is available for this report period.');
});

test('a slow earlier response cannot replace the latest selection', async () => {
  let finishFirstRequest;
  getFromApi.mockImplementationOnce(() => new Promise(resolve => { finishFirstRequest = resolve; }));
  require('../js/reports');
  changeRange('monthly');
  await settle();
  finishFirstRequest(emptyReport);
  await settle();

  expect(getFromApi).toHaveBeenLastCalledWith('/reports?range=monthly', 'admin-token');
  expect(element('report-results').hidden).toBe(false);
  expect(element('report-rows').rows).toHaveLength(1);
});

test('an API error can be retried for the selected period', async () => {
  getFromApi.mockRejectedValueOnce(new Error('Reports are unavailable.'));
  require('../js/reports');
  await settle();

  expect(element('retry-report').hidden).toBe(false);
  expect(element('report-status').textContent).toContain('Reports are unavailable.');
  element('retry-report').click();
  await settle();

  expect(getFromApi).toHaveBeenLastCalledWith('/reports?range=daily', 'admin-token');
  expect(element('retry-report').hidden).toBe(true);
  expect(element('report-results').hidden).toBe(false);
});

test('report values are visible when Chart.js cannot load', async () => {
  delete global.Chart;
  require('../js/reports');
  await settle();

  expect(element('report-charts').hidden).toBe(true);
  expect(element('report-values').open).toBe(true);
  expect(element('report-rows').rows).toHaveLength(1);
});
