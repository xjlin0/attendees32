/** The "Addresses" block: one line for the person, one per family, each with its places. */

export interface Place {
  id: string;
  street?: string | null;
  display_name?: string | null;
  address?: { raw?: string; latitude?: number | null; longitude?: number | null; formatted?: string } | null;
  [key: string]: any;
}

export interface PlaceButton {
  key: number;
  /** The place's id; absent on an "Add new address+" button. */
  value?: string;
  text: string;
  title?: string;
  desc: string;
  contentType?: string | number;
  objectId?: string;
  objectName?: string;
  addressRaw?: string;
  needsGeocoding?: boolean;
  cssClass: string;
  /** "add": follows the editing switch. "off": never enabled. "open": always enabled. */
  state: 'add' | 'off' | 'open';
}

export interface PlaceLine {
  key: number;
  cssClass: string;
  title?: string;
  label: string;
  buttons: PlaceButton[];
}

const NEW_CLASS = 'place-button-new place-button btn-outline-primary btn button btn-sm ';
const SAVED_CLASS = 'btn-outline-success place-button btn button btn-sm';
const NEW_TITLE = '+ Add the attendee to a new address';
const FAMILY = 0;

let keys = 0;
export const nextKey = () => ++keys;

const newButton = (attrs: Pick<PlaceButton, 'desc' | 'contentType' | 'objectId' | 'objectName'>): PlaceButton => ({
  key: nextKey(),
  text: 'Add new address+',
  title: NEW_TITLE,
  cssClass: NEW_CLASS,
  state: 'add',
  ...attrs,
});

const isGeocoded = (place: Place) => !!(place.address?.latitude && place.address?.longitude);

const savedButton = (place: Place, desc: string, objectId: string, objectName: string): PlaceButton => {
  const street = (place.street || '').replace(', USA', '');
  return {
    key: nextKey(),
    value: place.id,
    text: (place.display_name && !street.includes(place.display_name) ? place.display_name + ': ' : '') + street,
    desc,
    objectId,
    objectName,
    addressRaw: place.address?.raw,
    needsGeocoding: !isGeocoded(place),
    cssClass: SAVED_CLASS,
    state: 'open',
  };
};

export interface PlaceOwner {
  attendeeId: string;
  attendeeContentType: number;
  familyContentType: string;
  canAddPersonalAddress: boolean;
}

export const placeLines = (record: any, owner: PlaceOwner): PlaceLine[] => {
  const name = record.infos.names.original;
  const personal: PlaceLine = {
    key: nextKey(),
    cssClass: 'list-group-item',
    label: 'Personal',
    buttons: owner.canAddPersonalAddress
      ? [
          newButton({
            desc: `attendee address (${name})`,
            contentType: owner.attendeeContentType,
            objectId: owner.attendeeId,
            objectName: name,
          }),
        ]
      : [],
  };
  for (const place of record.places || []) {
    personal.buttons.push(savedButton(place, `attendee address (${place.street})`, owner.attendeeId, name));
  }

  const folkAttendees: any[] = record.folkattendee_set || [];
  const families = folkAttendees.filter((fa) => fa.folk && fa.folk.category === FAMILY).map((fa) => fa.folk);
  if (!families.length) {
    return [
      personal,
      {
        key: nextKey(),
        cssClass: 'list-group-item no-family',
        title: 'Please add address after creating family',
        label: 'No family created, please creating family first',
        buttons: [
          {
            key: nextKey(),
            text: '⬇⬇⬇ No family created, please creating family first',
            title: NEW_TITLE,
            desc: 'family address ',
            cssClass: 'place-button btn-outline-primary btn button btn-sm ',
            state: 'off',
          },
        ],
      },
    ];
  }

  return [
    personal,
    ...families.map((family) => ({
      key: nextKey(),
      cssClass: 'list-group-item ' + family.id,
      label: family.display_name,
      buttons: [
        newButton({
          desc: `family address (${family.display_name})`,
          contentType: owner.familyContentType,
          objectId: family.id,
          objectName: family.display_name,
        }),
        ...family.places.map((place: Place) =>
          savedButton(place, `${family.display_name} family address (${place.street})`, family.id, family.display_name),
        ),
      ],
    })),
  ];
};

/** The first family turns the placeholder line into that family's line. */
export const adoptFamily = (lines: PlaceLine[], family: { id: string; display_name: string }, contentType: string) => {
  for (const line of lines.filter((l) => l.cssClass.includes('no-family'))) {
    line.title = undefined;
    line.label = family.display_name;
    for (const button of line.buttons) {
      Object.assign(button, {
        cssClass: button.cssClass.includes('place-button-new') ? button.cssClass : button.cssClass + ' place-button-new',
        desc: `family address (${family.display_name})`,
        contentType,
        objectId: family.id,
        objectName: family.display_name,
        text: 'Add new address+',
        state: 'add',
      });
    }
  }
};

/** What saving the place popup does to the buttons: rename the one clicked, or add one after "new". */
export const placeSaved = (lines: PlaceLine[], clicked: PlaceButton, saved: any) => {
  const desc = `${clicked.desc.split(' (')[0]} (${saved.address.formatted})`;
  const text = `${saved.display_name}: ${saved.address.formatted}`;
  const geocoded = isGeocoded(saved);
  if (clicked.value) {
    clicked.desc = desc;
    clicked.text = text;
    clicked.addressRaw = saved.address?.raw;
    if (geocoded) clicked.needsGeocoding = false;
    return;
  }
  const line = lines.find((l) => l.buttons.includes(clicked));
  line?.buttons.splice(line.buttons.indexOf(clicked) + 1, 0, {
    key: nextKey(),
    value: saved.id,
    text,
    title: desc,
    desc,
    contentType: clicked.contentType,
    objectId: clicked.objectId,
    objectName: clicked.objectName,
    addressRaw: saved.address?.raw,
    needsGeocoding: !geocoded,
    cssClass: clicked.cssClass.replace('place-button-new', '').replace('btn-outline-primary', 'btn-outline-success'),
    state: 'open',
  });
};

export const removeButton = (lines: PlaceLine[], button: PlaceButton) => {
  for (const line of lines) {
    const index = line.buttons.indexOf(button);
    if (index >= 0) line.buttons.splice(index, 1);
  }
};

export interface AddressParts {
  extra?: string | null;
  streetNumber?: string | null;
  route?: string | null;
  city?: string | null;
  zip?: string | null;
  state: { name: string; code: string; country_name: string; country_code: string };
}

/**
 * The typed address of the popup, written into the place about to be saved: a new django-address
 * ("new_address" bypasses its model validation) or a new text on the existing one.
 */
export const applyTypedAddress = (place: any, parts: AddressParts, objectName: string | undefined) => {
  const trim = (value?: string | null) => value && value.trim();
  const extra = trim(parts.extra);
  const streetNumber = trim(parts.streetNumber) || '';
  const route = trim(parts.route) || '';
  const city = trim(parts.city);
  const zip = trim(parts.zip);
  const state = parts.state;
  const withoutZip = [streetNumber, route, extra, city, state.code].filter(Boolean).join(', ');
  const text = withoutZip + (zip ? `, ${zip}, ` : ', ') + state.country_name;

  if (!place.address?.id) {
    place.address = {
      raw: 'new',
      new_address: {
        raw: text,
        type: 'street',
        extra,
        formatted: `${objectName}: ${text}`,
        street_number: streetNumber,
        route,
        locality: city,
        postal_code: zip,
        state: state.name,
        state_code: state.code,
        country: state.country_name,
        country_code: state.country_code,
      },
    };
  } else {
    place.address.raw = text;
    place.address.formatted = `${objectName}: ${text}`;
  }
};

export const mapLink = (raw: string) => `https://www.google.com/maps/place/${raw.replaceAll(' ', '+')}`;
