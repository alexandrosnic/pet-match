const main = document.getElementById('main');
const nav = document.getElementById('nav');
const EMOJI = { dog: '🐶', cat: '🐱', other: '🐾' };

let me = null;
let view = 'deck';
let species = '';

// Build a DOM element; text always goes in as text nodes, never as HTML.
function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.flat().filter((c) => c != null));
  return el;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function photo(pet) {
  return pet.photo
    ? h('img', { className: 'photo', src: pet.photo, alt: pet.name, draggable: false })
    : h('div', { className: 'photo' }, EMOJI[pet.species]);
}

const ownerLabel = (pet) => (pet.owner_kind === 'shelter' ? '🏠 ' : '👤 ') + pet.owner_name;

function field(label, input) {
  return h('label', {}, label, input);
}

// Runs a form submit handler and shows any error under the form.
function onSubmit(form, handler) {
  const error = h('p', { className: 'error' });
  form.append(error);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    try {
      await handler(Object.fromEntries(new FormData(form)));
    } catch (err) {
      error.textContent = err.message;
    }
  });
  return form;
}

function renderAuth(signup = true) {
  const form = h(
    'form',
    {},
    h('h2', {}, signup ? 'Create an account' : 'Log in'),
    signup ? field('Name (or shelter name)', h('input', { name: 'name', required: true })) : null,
    field('Email', h('input', { name: 'email', type: 'email', required: true })),
    field('Password', h('input', { name: 'password', type: 'password', required: true, minLength: 8 })),
    signup ? field('City', h('input', { name: 'city', required: true })) : null,
    signup
      ? field(
          'I am',
          h('select', { name: 'kind' }, h('option', { value: 'person' }, 'A person'), h('option', { value: 'shelter' }, 'A shelter'))
        )
      : null,
    h('button', { className: 'primary' }, signup ? 'Sign up' : 'Log in'),
    h('button', { type: 'button', className: 'link', onclick: () => renderAuth(!signup) }, signup ? 'I already have an account' : 'Create an account')
  );
  onSubmit(form, async (data) => {
    me = await api('POST', signup ? '/api/signup' : '/api/login', data);
    render();
  });
  main.replaceChildren(
    h('p', { className: 'muted' }, 'Swipe through pets looking for a home. Anyone can adopt, and anyone can list a pet.'),
    form
  );
}

async function renderDeck() {
  const filters = h(
    'div',
    { className: 'filters' },
    [['', 'All'], ['dog', 'Dogs'], ['cat', 'Cats'], ['other', 'Other']].map(([value, label]) =>
      h('button', { className: species === value ? 'active' : '', onclick: () => ((species = value), renderDeck()) }, label)
    )
  );
  const deck = await api('GET', '/api/deck' + (species ? `?species=${species}` : ''));
  const stage = h('div', { className: 'deck' });
  main.replaceChildren(filters, stage);

  function next() {
    const pet = deck.shift();
    if (!pet) {
      if (stage.dataset.swiped) return renderDeck();
      stage.replaceChildren(h('p', { className: 'empty muted' }, 'No more pets to show right now. Check back later.'));
      return;
    }
    const card = h(
      'div',
      { className: 'card' },
      photo(pet),
      h(
        'div',
        { className: 'info' },
        h('h3', {}, `${pet.name}, ${pet.age}`),
        h('span', { className: 'badge' }, `📍 ${pet.city}`),
        ' ',
        h('span', { className: 'badge' }, ownerLabel(pet)),
        h('p', {}, pet.description)
      )
    );

    async function swipe(liked) {
      stage.dataset.swiped = '1';
      card.style.transition = 'transform 0.25s, opacity 0.25s';
      card.style.transform = `translateX(${liked ? 500 : -500}px) rotate(${liked ? 20 : -20}deg)`;
      card.style.opacity = '0';
      await api('POST', '/api/swipes', { petId: pet.id, liked });
      next();
    }

    let startX = null;
    card.addEventListener('pointerdown', (e) => {
      startX = e.clientX;
      card.setPointerCapture(e.pointerId);
    });
    card.addEventListener('pointermove', (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      card.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`;
    });
    card.addEventListener('pointerup', (e) => {
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 100) swipe(dx > 0);
      else card.style.transform = '';
    });

    stage.replaceChildren(
      card,
      h(
        'div',
        { className: 'actions' },
        h('button', { title: 'Pass', onclick: () => swipe(false) }, '✖️'),
        h('button', { title: 'Like', className: 'primary', onclick: () => swipe(true) }, '❤️')
      ),
      h('p', { className: 'muted', style: 'text-align:center' }, 'Liking a pet shares your name and email with whoever listed it.')
    );
  }
  next();
}

async function renderLikes() {
  const pets = await api('GET', '/api/likes');
  main.replaceChildren(
    h('h2', {}, 'Pets you liked'),
    pets.length
      ? h(
          'div',
          { className: 'list' },
          pets.map((pet) =>
            h(
              'div',
              { className: 'card row' },
              photo(pet),
              h(
                'div',
                {},
                h('h3', {}, `${pet.name}, ${pet.age}`),
                pet.adopted ? h('span', { className: 'badge' }, 'Already adopted') : null,
                h('p', { className: 'muted' }, `${ownerLabel(pet)} · ${pet.city}`),
                h('p', {}, 'Contact: ', h('a', { href: `mailto:${pet.owner_email}` }, pet.owner_email))
              )
            )
          )
        )
      : h('p', { className: 'empty muted' }, 'Nothing yet. Like a pet and it will show up here.')
  );
}

// Shrink the chosen photo in the browser so it is small enough to store.
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = URL.createObjectURL(file);
  });
}

async function renderMine() {
  const pets = await api('GET', '/api/pets/mine');
  const form = h(
    'form',
    {},
    h('h2', {}, 'List a pet for adoption'),
    field('Name', h('input', { name: 'name', required: true, maxLength: 60 })),
    field(
      'Species',
      h('select', { name: 'species' }, h('option', { value: 'dog' }, 'Dog'), h('option', { value: 'cat' }, 'Cat'), h('option', { value: 'other' }, 'Other'))
    ),
    field('Age', h('input', { name: 'age', required: true, maxLength: 30, placeholder: 'e.g. 2 years' })),
    field('City', h('input', { name: 'city', required: true, maxLength: 80, value: me.city })),
    field('About', h('textarea', { name: 'description', required: true, maxLength: 600, rows: 3 })),
    field('Photo (optional)', h('input', { name: 'photo', type: 'file', accept: 'image/*' })),
    h('button', { className: 'primary' }, 'Add listing')
  );
  onSubmit(form, async (data) => {
    data.photo = data.photo && data.photo.size ? await resizePhoto(data.photo) : null;
    await api('POST', '/api/pets', data);
    renderMine();
  });

  main.replaceChildren(
    form,
    h('h2', { style: 'margin-top:24px' }, 'Your listings'),
    pets.length
      ? h(
          'div',
          { className: 'list' },
          pets.map((pet) =>
            h(
              'div',
              { className: 'card row' },
              photo(pet),
              h(
                'div',
                {},
                h('h3', {}, `${pet.name}, ${pet.age}`),
                pet.adopted ? h('span', { className: 'badge' }, 'Adopted') : null,
                pet.interested.length
                  ? h(
                      'ul',
                      {},
                      pet.interested.map((u) => h('li', {}, `${u.name} (${u.city}) · `, h('a', { href: `mailto:${u.email}` }, u.email)))
                    )
                  : h('p', { className: 'muted' }, 'No one has liked this pet yet.'),
                h(
                  'p',
                  {},
                  h(
                    'button',
                    {
                      onclick: async () => {
                        await api('POST', '/api/pets/adopted', { petId: pet.id, adopted: !pet.adopted });
                        renderMine();
                      },
                    },
                    pet.adopted ? 'Mark as available' : 'Mark as adopted'
                  )
                )
              )
            )
          )
        )
      : h('p', { className: 'muted' }, 'You have not listed any pets.')
  );
}

function render() {
  nav.hidden = !me;
  if (!me) return renderAuth();
  for (const button of nav.querySelectorAll('[data-view]')) {
    button.classList.toggle('active', button.dataset.view === view);
  }
  ({ deck: renderDeck, likes: renderLikes, mine: renderMine })[view]();
}

nav.addEventListener('click', async (event) => {
  if (event.target.dataset.view) view = event.target.dataset.view;
  else if (event.target.id === 'logout') {
    await api('POST', '/api/logout');
    me = null;
  } else return;
  render();
});

api('GET', '/api/me').then((user) => {
  me = user;
  render();
});
