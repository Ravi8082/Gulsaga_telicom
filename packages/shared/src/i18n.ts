// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export type TextDirection = 'ltr' | 'rtl';

export interface Dictionaries {
  en: Record<string, string>;
  hi: Record<string, string>;
}

/**
 * Phase 1 ships the shell and common states in both languages. Longer marketing
 * copy stays English-first; Hindi pages can be added without changing keys.
 */
export const dictionaries: Dictionaries = {
  en: {
    'nav.myDay': 'My Day',
    'nav.leads': 'Leads',
    'nav.pipeline': 'Pipeline',
    'nav.importLeads': 'Import leads',
    'nav.leadForms': 'Lead forms',
    'nav.callQueue': 'Call Queue',
    'nav.followUps': 'Follow-ups',
    'nav.campaigns': 'Campaigns',
    'nav.tasks': 'Tasks',
    'nav.conversations': 'Email & Conversations',
    'nav.quotations': 'Quotations & Documents',
    'nav.incentives': 'Incentives',
    'nav.performance': 'My Performance',
    'nav.aiCoach': 'AI Coach',
    'nav.notifications': 'Notifications',
    'nav.profile': 'Profile & Settings',
    'nav.team': 'Team',
    'nav.operations': 'Operations',
    'nav.quality': 'Quality',
    'nav.business': 'Business',
    'nav.members': 'Members',
    'nav.roles': 'Roles & Permissions',
    'nav.audit': 'Audit log',
    'nav.settings': 'Organization settings',
    'nav.billing': 'Plan & usage',
    'state.loading': 'Loading…',
    'state.empty': 'Nothing here yet.',
    'state.error': 'Something went wrong. Try again.',
    'state.denied': 'You do not have access to this area.',
    'state.retry': 'Retry',
    'state.saved': 'Saved',
    'state.saving': 'Saving…',
    'state.soon': 'Coming soon',
    'auth.signOut': 'Sign out',
    'auth.signIn': 'Sign in',
    'app.workspace': 'Workspace',
    'app.administration': 'Administration',
    'app.setupProgress': 'Setup progress',
    'app.continueSetup': 'Continue setup',
    'app.createOrg': 'Create an organization',
    'app.noOrg': 'No organization yet',
    'app.notBuiltYet': 'Not built yet',
    'app.signedInAs': 'Signed in as',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'theme.system': 'System',
    'language.label': 'Language',
  },
  hi: {
    'nav.myDay': 'मेरा दिन',
    'nav.leads': 'लीड्स',
    'nav.pipeline': 'पाइपलाइन',
    'nav.importLeads': 'लीड्स आयात करें',
    'nav.leadForms': 'लीड फ़ॉर्म',
    'nav.callQueue': 'कॉल क्यू',
    'nav.followUps': 'फॉलो-अप',
    'nav.campaigns': 'कैंपेन',
    'nav.tasks': 'कार्य',
    'nav.conversations': 'ईमेल और बातचीत',
    'nav.quotations': 'कोटेशन और दस्तावेज़',
    'nav.incentives': 'इंसेंटिव',
    'nav.performance': 'मेरा प्रदर्शन',
    'nav.aiCoach': 'एआई कोच',
    'nav.notifications': 'सूचनाएं',
    'nav.profile': 'प्रोफ़ाइल और सेटिंग्स',
    'nav.team': 'टीम',
    'nav.operations': 'संचालन',
    'nav.quality': 'गुणवत्ता',
    'nav.business': 'व्यवसाय',
    'nav.members': 'सदस्य',
    'nav.roles': 'भूमिकाएं और अनुमतियां',
    'nav.audit': 'ऑडिट लॉग',
    'nav.settings': 'संस्था सेटिंग्स',
    'nav.billing': 'प्लान और उपयोग',
    'state.loading': 'लोड हो रहा है…',
    'state.empty': 'अभी यहां कुछ नहीं है।',
    'state.error': 'कुछ गड़बड़ हुई। फिर कोशिश करें।',
    'state.denied': 'इस हिस्से तक आपकी पहुंच नहीं है।',
    'state.retry': 'फिर कोशिश करें',
    'state.saved': 'सेव हो गया',
    'state.saving': 'सेव हो रहा है…',
    'state.soon': 'जल्द आएगा',
    'auth.signOut': 'साइन आउट',
    'auth.signIn': 'साइन इन',
    'app.workspace': 'वर्कस्पेस',
    'app.administration': 'प्रशासन',
    'app.setupProgress': 'सेटअप प्रगति',
    'app.continueSetup': 'सेटअप जारी रखें',
    'app.createOrg': 'संस्था बनाएं',
    'app.noOrg': 'अभी कोई संस्था नहीं',
    'app.notBuiltYet': 'अभी बना नहीं है',
    'app.signedInAs': 'साइन इन किया गया:',
    'theme.light': 'लाइट',
    'theme.dark': 'डार्क',
    'theme.system': 'सिस्टम',
    'language.label': 'भाषा',
  },
};

export type TranslationKey = keyof typeof dictionaries.en;

export function translate(locale: string, key: TranslationKey): string {
  const dictionary = locale === 'hi' ? dictionaries.hi : dictionaries.en;
  return dictionary[key] ?? dictionaries.en[key] ?? key;
}
