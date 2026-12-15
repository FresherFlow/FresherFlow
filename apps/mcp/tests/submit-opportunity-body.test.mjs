import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the submit_opportunity request-body builder, lifted
 * verbatim from submitOpportunity() in src/api/submissions.ts.
 *
 * Seam: toSubmitOpportunityBody(input) — the pure input -> wire-body mapping.
 * submitOpportunity() keeps the fetch and the SubmitOpportunityOutput parse.
 * Inclusion rules as implemented (three distinct gates):
 *   always:        title, companyName, jobUrl
 *   truthy-gated:  most optional fields (if (input.x) ...) — '' / 0 drop out,
 *                  but [] is truthy and is included
 *   !== undefined: experienceMin, experienceMax, applicationDetails
 *                  (0 and null applicationDetails survive)
 *   !== undefined && !== null: salaryMin, salaryMax (0 survives, null drops)
 * description is truthy-gated like the other optionals, between salary and
 * eligibility in insertion order.
 */

const { toSubmitOpportunityBody } = await loadModule('api/submissions.ts', 'src');

const minimalInput = () => ({
  title: 'Frontend Engineer',
  companyName: 'Acme',
  jobUrl: 'https://acme.example/jobs/1',
  description: 'Build things.',
});

const fullInput = () => ({
  title: 'Frontend Engineer',
  companyName: 'Acme',
  jobUrl: 'https://acme.example/jobs/1',
  location: 'Hyderabad',
  locations: ['Hyderabad', 'Bangalore'],
  employmentType: 'FULL_TIME',
  employmentTypes: 'FULL_TIME',
  category: 'job',
  dates: ['2026-10-04'],
  dateRange: '4th Oct',
  timeRange: '10am - 2pm',
  venueAddress: '1 Main Street',
  salary: '5-7 LPA',
  description: 'Build things.',
  eligibility: 'B.Tech 2026',
  skills: ['React', 'TypeScript'],
  passoutYears: [2026],
  sourceUrl: 'https://acme.example/apply',
  contactEmail: 'hr@acme.example',
  companyWebsite: 'https://acme.example',
  companyLogoUrl: 'https://acme.example/logo.png',
  workMode: 'HYBRID',
  salaryPeriod: 'YEARLY',
  experienceMin: 0,
  experienceMax: 2,
  jobFunction: 'Software Engineering',
  allowedDegrees: ['DEGREE'],
  allowedCourses: ['B.Tech'],
  allowedSpecializations: ['Computer Science'],
  stipend: 'Rs 20,000/month',
  incentives: 'Cab',
  selectionProcess: 'Technical interview',
  notesHighlights: 'Immediate joiner',
  tags: ['Fresher'],
  salaryMin: 0,
  salaryMax: 700000,
  venueLink: 'https://maps.example/venue',
  reportingTime: '10:00',
  applicationDetails: { method: 'DIRECT' },
  expiresAt: '2027-01-01T00:00',
});

test('toSubmitOpportunityBody: minimal input sends only the always-present fields plus description', () => {
  const body = toSubmitOpportunityBody(minimalInput());
  assert.deepEqual(body, {
    title: 'Frontend Engineer',
    companyName: 'Acme',
    jobUrl: 'https://acme.example/jobs/1',
    description: 'Build things.',
  });
  assert.deepEqual(Object.keys(body), ['title', 'companyName', 'jobUrl', 'description']);
  for (const absent of ['location', 'locations', 'skills', 'salaryMin', 'applicationDetails', 'experienceMin']) {
    assert.equal(absent in body, false, absent + ' must be absent, not undefined-valued');
  }
});

test('toSubmitOpportunityBody: full input passes every field through, in wire insertion order', () => {
  const input = fullInput();
  const body = toSubmitOpportunityBody(input);
  assert.deepEqual(body, {
    title: 'Frontend Engineer',
    companyName: 'Acme',
    jobUrl: 'https://acme.example/jobs/1',
    location: 'Hyderabad',
    locations: ['Hyderabad', 'Bangalore'],
    employmentType: 'FULL_TIME',
    employmentTypes: 'FULL_TIME',
    category: 'job',
    dates: ['2026-10-04'],
    dateRange: '4th Oct',
    timeRange: '10am - 2pm',
    venueAddress: '1 Main Street',
    salary: '5-7 LPA',
    description: 'Build things.',
    eligibility: 'B.Tech 2026',
    skills: ['React', 'TypeScript'],
    passoutYears: [2026],
    sourceUrl: 'https://acme.example/apply',
    contactEmail: 'hr@acme.example',
    companyWebsite: 'https://acme.example',
    companyLogoUrl: 'https://acme.example/logo.png',
    workMode: 'HYBRID',
    salaryPeriod: 'YEARLY',
    experienceMin: 0,
    experienceMax: 2,
    jobFunction: 'Software Engineering',
    allowedDegrees: ['DEGREE'],
    allowedCourses: ['B.Tech'],
    allowedSpecializations: ['Computer Science'],
    stipend: 'Rs 20,000/month',
    incentives: 'Cab',
    selectionProcess: 'Technical interview',
    notesHighlights: 'Immediate joiner',
    tags: ['Fresher'],
    salaryMin: 0,
    salaryMax: 700000,
    venueLink: 'https://maps.example/venue',
    reportingTime: '10:00',
    applicationDetails: { method: 'DIRECT' },
    expiresAt: '2027-01-01T00:00',
  });
  assert.deepEqual(Object.keys(body), [
    'title', 'companyName', 'jobUrl', 'location', 'locations', 'employmentType',
    'employmentTypes', 'category', 'dates', 'dateRange', 'timeRange', 'venueAddress',
    'salary', 'description', 'eligibility', 'skills', 'passoutYears', 'sourceUrl',
    'contactEmail', 'companyWebsite', 'companyLogoUrl', 'workMode', 'salaryPeriod',
    'experienceMin', 'experienceMax', 'jobFunction', 'allowedDegrees', 'allowedCourses',
    'allowedSpecializations', 'stipend', 'incentives', 'selectionProcess',
    'notesHighlights', 'tags', 'salaryMin', 'salaryMax', 'venueLink', 'reportingTime',
    'applicationDetails', 'expiresAt',
  ]);
  // Values are assigned, not copied or rebuilt.
  assert.strictEqual(body.locations, input.locations);
  assert.strictEqual(body.skills, input.skills);
  assert.strictEqual(body.applicationDetails, input.applicationDetails);
});

test('toSubmitOpportunityBody: truthy-gated fields drop empty strings but keep empty arrays', () => {
  const body = toSubmitOpportunityBody({
    ...minimalInput(),
    location: '',
    salary: '',
    venueLink: '',
    description: 'Build things.',
    locations: [],
    skills: [],
    dates: [],
    tags: [],
  });
  for (const absent of ['location', 'salary', 'venueLink']) {
    assert.equal(absent in body, false, absent + ' (empty string) must be dropped');
  }
  // [] is truthy: the gate is if (input.x), so empty arrays are sent as-is.
  assert.deepEqual(body.locations, []);
  assert.deepEqual(body.skills, []);
  assert.deepEqual(body.dates, []);
  assert.deepEqual(body.tags, []);
});

test('toSubmitOpportunityBody: numeric gates keep 0 and drop only what each gate names', () => {
  const zeroes = toSubmitOpportunityBody({
    ...minimalInput(),
    experienceMin: 0,
    experienceMax: 0,
    salaryMin: 0,
    salaryMax: 0,
  });
  assert.equal(zeroes.experienceMin, 0);
  assert.equal(zeroes.experienceMax, 0);
  assert.equal(zeroes.salaryMin, 0);
  assert.equal(zeroes.salaryMax, 0);

  const nulls = toSubmitOpportunityBody({
    ...minimalInput(),
    salaryMin: null,
    salaryMax: null,
  });
  // salaryMin/Max gate excludes null as well as undefined.
  assert.equal('salaryMin' in nulls, false);
  assert.equal('salaryMax' in nulls, false);

  const undef = toSubmitOpportunityBody({
    ...minimalInput(),
    experienceMin: undefined,
    experienceMax: undefined,
    salaryMin: undefined,
    salaryMax: undefined,
  });
  for (const absent of ['experienceMin', 'experienceMax', 'salaryMin', 'salaryMax']) {
    assert.equal(absent in undef, false, absent + ' (undefined) must be absent');
  }
});

test('toSubmitOpportunityBody: applicationDetails null is sent, undefined is not', () => {
  // Gate is !== undefined only: an explicit null (direct-redirect marker in
  // the schema) reaches the wire verbatim.
  const withNull = toSubmitOpportunityBody({ ...minimalInput(), applicationDetails: null });
  assert.equal('applicationDetails' in withNull, true);
  assert.strictEqual(withNull.applicationDetails, null);

  const withObject = toSubmitOpportunityBody({
    ...minimalInput(),
    applicationDetails: { method: 'FORM', platform: 'Google Forms' },
  });
  assert.deepEqual(withObject.applicationDetails, { method: 'FORM', platform: 'Google Forms' });

  const absent = toSubmitOpportunityBody(minimalInput());
  assert.equal('applicationDetails' in absent, false);
});

test('toSubmitOpportunityBody: unknown input keys never reach the body', () => {
  const body = toSubmitOpportunityBody({ ...minimalInput(), bogusField: 'x', extra: 1 });
  assert.equal('bogusField' in body, false);
  assert.equal('extra' in body, false);
  assert.deepEqual(Object.keys(body), ['title', 'companyName', 'jobUrl', 'description']);
});
