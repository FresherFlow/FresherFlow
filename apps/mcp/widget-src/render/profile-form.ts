import { node, list, text, actionButton } from './shared.js';

type Ask = (message: string) => void;
type ControlKind = 'text' | 'number' | 'textarea' | 'select' | 'list' | 'checkgroup' | 'bool';
type Control = { field: string; el: HTMLElement; kind: ControlKind; valueOpt?: string };

/**
 * Editable profile form, deliberately grouped into collapsed sections: this
 * is a REVIEW/correction surface (after resume extraction or for specific
 * fixes), not the primary data-entry path — the preferred flow is the user
 * uploading a resume and the model filling the profile, then showing this
 * form so the user can spot anything wrong. Submitting sends the collected
 * values back into the conversation as a chat message so the normal
 * preview -> confirm update tools still gate every write. Without host
 * message support there is no submit button — display-only, never dead.
 */
export function renderProfileForm(data: Record<string, unknown>, ask?: Ask): HTMLElement {
  const root = node('div', 'card profile-form');
  root.append(node('h3', 'section-title', 'Your FresherFlow profile'));
  if (!ask) root.append(node('p', 'form-hint', 'Open this form in ChatGPT to submit changes.'));
  else root.append(node('p', 'form-hint', 'Tip: uploading your resume in chat fills this faster — reply with your resume and I will do it for you.'));

  const controls: Control[] = [];
  const str = (key: string): string => text(data[key]);
  const arr = (key: string): string[] => list(data[key]);

  const textInput = (field: string, value: string, type = 'text'): HTMLInputElement => {
    const el = document.createElement('input');
    el.className = 'form-input';
    el.setAttribute('data-field', field);
    el.setAttribute('type', type);
    el.value = value;
    return el;
  };

  const section = (title: string, open = false): HTMLElement => {
    const el = document.createElement('details');
    el.className = 'form-section';
    if (open) el.setAttribute('open', '');
    el.append(node('summary', 'section-title', title));
    root.append(el);
    return el;
  };

  const addField = (parent: HTMLElement, labelText: string, control: HTMLElement, field: string, kind: ControlKind = 'text', valueOpt?: string) => {
    const wrap = node('div', 'form-field');
    wrap.append(node('label', 'form-label', labelText), control);
    parent.append(wrap);
    controls.push({ field, el: control, kind, valueOpt });
    return control;
  };

  const select = (field: string, options: Array<[string, string]>, current: string): HTMLSelectElement => {
    const el = document.createElement('select');
    el.className = 'form-input';
    el.setAttribute('data-field', field);
    for (const [value, label] of options) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      el.append(opt);
    }
    el.value = current;
    return el;
  };

  const suggestions = arr('usernameSuggestions');
  if (data.usernameMissing === true || suggestions.length > 0) {
    const usernameInput = textInput('desiredUsername', '');
    addField(root, 'Username (assigned once — pick carefully)', usernameInput, 'desiredUsername');
    if (suggestions.length) {
      const chips = node('div', 'badges');
      for (const suggestion of suggestions) {
        chips.append(actionButton(suggestion, 'skill', () => { usernameInput.value = suggestion; }));
      }
      root.append(chips);
    }
    root.append(node('p', 'form-hint', 'Pick a suggestion or type your own. Usernames are assigned once and cannot be changed here afterwards.'));
  }

  const nameSection = section('Name & headline', true);
  addField(nameSection, 'First name', textInput('firstName', str('firstName')), 'firstName');
  addField(nameSection, 'Last name', textInput('lastName', str('lastName')), 'lastName');
  addField(nameSection, 'Headline', textInput('headline', str('headline')), 'headline');

  const aboutSection = section('About & skills');
  const about = document.createElement('textarea');
  about.className = 'form-input';
  about.setAttribute('data-field', 'about');
  about.value = str('about');
  addField(aboutSection, 'About', about, 'about', 'textarea');
  addField(aboutSection, 'Skills (comma separated)', textInput('skills', arr('skills').join(', ')), 'skills', 'list');

  const eduSection = section('Education');
  addField(eduSection, 'Education level', select('educationLevel', [
    ['', 'Not set'], ['TENTH', '10th'], ['INTER', '12th / Intermediate'], ['DIPLOMA', 'Diploma'], ['DEGREE', 'Degree'], ['PG', 'Postgraduate'],
  ], str('educationLevel')), 'educationLevel', 'select');
  addField(eduSection, 'Degree / course', textInput('gradCourse', str('gradCourse')), 'gradCourse');
  addField(eduSection, 'Specialization / branch', textInput('gradSpecialization', str('gradSpecialization')), 'gradSpecialization');
  addField(eduSection, 'Graduation year', textInput('gradYear', data.gradYear ? String(data.gradYear) : '', 'number'), 'gradYear', 'number');
  addField(eduSection, 'College', textInput('collegeName', str('collegeName')), 'collegeName');
  addField(eduSection, 'College state', textInput('collegeState', str('collegeState')), 'collegeState');

  const prefSection = section('Preferences & location');
  addField(prefSection, 'Current city (where you live now)', textInput('currentCity', str('currentCity')), 'currentCity');
  addField(prefSection, 'Preferred cities for jobs (comma separated)', textInput('preferredCities', arr('preferredCities').join(', ')), 'preferredCities', 'list');
  const workModesWrap = node('div', 'form-row');
  for (const mode of ['REMOTE', 'HYBRID', 'ONSITE']) {
    const label = node('label', 'form-check');
    const box = document.createElement('input');
    box.setAttribute('type', 'checkbox');
    box.setAttribute('data-field', 'workModes');
    box.setAttribute('data-value', mode);
    (box as HTMLInputElement).checked = arr('workModes').includes(mode);
    label.append(box, node('span', '', mode.charAt(0) + mode.slice(1).toLowerCase()));
    workModesWrap.append(label);
    controls.push({ field: 'workModes', el: box, kind: 'checkgroup', valueOpt: mode });
  }
  const workField = node('div', 'form-field');
  workField.append(node('label', 'form-label', 'Work modes'), workModesWrap);
  prefSection.append(workField);
  addField(prefSection, 'Availability', select('availability', [
    ['', 'Not set'], ['IMMEDIATE', 'Immediate'], ['DAYS_15', 'In 15 days'], ['MONTH_1', 'In a month'],
  ], str('availability')), 'availability', 'select');
  const relocate = document.createElement('input');
  relocate.setAttribute('type', 'checkbox');
  relocate.setAttribute('data-field', 'willingToRelocate');
  (relocate as HTMLInputElement).checked = data.willingToRelocate === true;
  const relabel = node('label', 'form-check');
  relabel.append(relocate, node('span', '', 'Willing to relocate'));
  const relWrap = node('div', 'form-field');
  relWrap.append(relabel);
  prefSection.append(relWrap);
  controls.push({ field: 'willingToRelocate', el: relocate, kind: 'bool' });

  const linksSection = section('Links & CTC');
  addField(linksSection, 'GitHub URL', textInput('githubUrl', str('githubUrl'), 'url'), 'githubUrl');
  addField(linksSection, 'LinkedIn URL', textInput('linkedinUrl', str('linkedinUrl'), 'url'), 'linkedinUrl');
  addField(linksSection, 'Portfolio URL', textInput('portfolioUrl', str('portfolioUrl'), 'url'), 'portfolioUrl');
  addField(linksSection, 'Resume URL', textInput('resumeUrl', str('resumeUrl'), 'url'), 'resumeUrl');
  addField(linksSection, 'Expected CTC (LPA per year)', textInput('expectedCtc', data.expectedCtc ? String(data.expectedCtc) : '', 'number'), 'expectedCtc', 'number');

  if (ask) {
    root.append(actionButton('Submit profile', 'apply', () => {
      const payload: Record<string, unknown> = {};
      for (const control of controls) {
        const el = control.el as HTMLInputElement;
        if (control.kind === 'text' || control.kind === 'textarea' || control.kind === 'select') {
          const value = el.value?.trim();
          if (value) payload[control.field] = value;
        } else if (control.kind === 'number') {
          const value = el.value?.trim();
          if (value) {
            const num = Number(value);
            if (Number.isFinite(num)) payload[control.field] = num;
          }
        } else if (control.kind === 'list') {
          const values = (el.value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
          if (values.length) payload[control.field] = values;
        } else if (control.kind === 'bool') {
          payload[control.field] = el.checked === true;
        }
      }
      const modes = controls
        .filter((c) => c.kind === 'checkgroup' && (c.el as HTMLInputElement).checked)
        .map((c) => c.valueOpt);
      if (modes.length) payload.workModes = modes;
      ask(`Please update my profile with these form values. Preview first with the profile tools, then confirm with me before saving: ${JSON.stringify(payload)}`);
    }));
  }
  return root;
}