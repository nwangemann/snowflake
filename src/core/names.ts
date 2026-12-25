// The words a flake's name is drawn from: two main lists, and for each kind of thing a flake can
// be made with a pool of words that have something to do with it. `naming.ts` does the drawing.
//
// THESE LISTS ARE A FILE FORMAT, frozen at the first publication. A name is drawn by a word's
// place in its list, so a word added, removed, moved or respelled renames flakes that people
// have already saved and shared, and so does a kind moved to another pool. A kind with no pool
// (`null` below) has no words and never gets any: a new stamp, motif or decoration style is given
// its pool in the change that adds it, or `null` for good.
//
// A pool hints at its kind and never names it: the heart pool has no "Heart" in it.

import type { DecorStyle } from './decor.ts';
import type { Motif } from './patterns.ts';
import type { StartingShape } from './shapes.ts';
import type { StampId } from './stamps.ts';
import type { SymmetryOrder } from './symmetry.ts';

const words = (text: string): readonly string[] => text.trim().split(/\s+/);

/** The main lists: a name with no leaning takes both words here. */
export const NAME_WORDS = {
  adjectives: words(`
  Quiet Silver Frosted Midnight Gentle Northern Tranquil Drifting Glass Woolen Starlit Early
  Hidden Pale Hushed Winter Evening Feathered Lantern Distant Sleeping Crystal Velvet Wandering
  First Newfound Little Bright Still Paper Moonlit Firelit Tender Icy Soft Far
  Kind Steady Clear Snowy Amber Ember Hearth Candle Mitten Cedar Juniper Sleepy
  Silent Gilded Mellow Dreaming Faraway Twilight Wintry Glowing Sparkly Downy Silken Linen
  Flannel Cozy Snug Merry Blithe Gracious Patient Faithful Lucky Borrowed Secret Whispered
  Dancing Floating Falling Tumbling Waking Dozing Nestled Mended Airy Glacial Arctic Boreal
  Nordic Hilltop Fireside Candlelit Lamplit Misty Rosy Ivory Pewter Copper Cinnamon Nutmeg
  Peppermint Plum Holly Willow Heather Lavender Shy Brave Curious Wistful Nimble Serene
  Lingering Homeward Solstice Midwinter Snowbound Windswept Olden Dainty Graceful Peaceful Unhurried Toasty
  `),
  nouns: words(`
  Lantern Star Feather Lace Window Sparrow Compass Ribbon Harbor Meadow Thistle Wreath
  Garland Comet Mirror Petal Crown Anchor Bell Fern Frost Glow Halo Kite
  Loom Mitten Nest Orbit Pine Quill River Sleigh Thimble Candle Violet Whisper
  Aurora Birch Cloud Dawn Ember Flurry Glacier Hearth Icicle Juniper Kettle Lullaby
  Snowdrift Valley Hillside Brook Creek Lake Fjord Shore Island Marsh Dale Glen
  Dell Orchard Garden Arbor Trellis Gate Lane Path Bridge Cottage Cabin Chimney
  Attic Porch Doorstep Lamp Wick Taper Spark Flicker Glimmer Shimmer Gleam Beacon
  Lighthouse Murmur Sigh Carol Hymn Song Ballad Sonnet Fable Story Rhyme Riddle
  Secret Wish Promise Memory Dream Slumber Reverie Blanket Shawl Scarf Stocking Button
  Yarn Tassel Trinket Keepsake Token Parcel Letter Postcard Envelope Wren Robin Finch
  Chickadee Dove Swan Heron Fox Hare Fawn Otter Ermine Reindeer Snowbird Acorn
  Chestnut Berry Holly Moss Lichen Willow Aspen Rowan Sled Skate Snowshoe Toboggan
  Cocoa Cider Teacup Toffee Sugarplum Gingersnap Solstice Zephyr Breeze Snowfall Moonbeam Rime
  Twilight Evening Morning Vesper Daybreak Starlight Sunbeam Skylight Horizon Northwind Mistletoe Marzipan
  `),
} as const;

/** The words of one pool, in the two places of a name. */
export interface NamePool {
  readonly adjectives: readonly string[];
  readonly nouns: readonly string[];
}

const pool = (adjectives: string, nouns: string): NamePool => ({
  adjectives: words(adjectives),
  nouns: words(nouns),
});

export const NAME_POOLS = {
  spots: pool(
    'Polka Speckled Freckled Stippled Bubbly Peppered Spotted Sprinkled Pebbled Buttoned Dimpled Marbled',
    'Bubble Porthole Freckle Confetti Ladybug Marble Peppercorn Domino Snowball Pompom Speckle Dimple',
  ),
  diamond: pool(
    'Faceted Jeweled Glinting Harlequin Argyle Prismatic Sparkling Tiled Quilted Checkered Latticed Brilliant',
    'Facet Jewel Gem Prism Pendant Lozenge Lattice Sequin Chandelier Tiara Brooch Mosaic',
  ),
  triangle: pool(
    'Sailing Gabled Voyaging Tented Bannered Festooned Seafaring Regatta Rooftop Canvas Festive Nautical',
    'Sail Pennant Bunting Marquee Gable Pyramid Prow Mast Sloop Schooner Banner Awning',
  ),
  comb: pool(
    'Saffron Buzzing Candied Drowsy Sunlit Beeswax Nectared Summery Pollen Humming Tawny Flaxen',
    'Hive Clover Bumblebee Apiary Skep Dandelion Mead Thyme Marjoram Wildflower Linden Nectar',
  ),
  star: pool(
    'Celestial Twinkling Stellar Cosmic Wishing Sidereal Heavenly Glittering Astral Guiding Polar Spangled',
    'Constellation Galaxy Nova Nebula Zodiac Planet Orion Vega Polaris Meteor Twinkle Telescope',
  ),
  heart: pool(
    'Tender Beloved Fond Darling Dear Cherished Devoted Smitten Adoring Blushing Sweet True',
    'Locket Valentine Embrace Serenade Cupid Devotion Courtship Kiss Posy Bouquet Waltz Vow',
  ),
  drop: pool(
    'Rainy Misting Dewy Drizzled Cloudy Thawing Rainswept Glistening Brimming Showery Pattering Splashing',
    'Rain Drizzle Mizzle Dew Thaw Galosh Brooklet Fountain Rainfall Umbrella Rivulet Cascade',
  ),
  moon: pool(
    'Tidal Lunar Crescent Luminous Nocturnal Gibbous Harvest Eclipsed Nightly Silvered Slumbering Owlish',
    'Nocturne Tide Eclipse Owl Nightingale Moth Luna Selene Firefly Nightfall Lunette Eventide',
  ),
  leaf: pool(
    'Verdant Autumn Rustling Russet Hazel Windblown Budding Fluttering Pressed Dappled Ochre Gathered',
    'Frond Sprig Laurel Ivy Mint Sage Sorrel Bramble Tendril Bud Rustle Herbarium',
  ),
  tree: pool(
    'Evergreen Wooded Timbered Forest Sylvan Balsam Woodland Shaded Fragrant Mossy Tinsel Towering',
    'Grove Hollow Copse Thicket Bough Spruce Fir Sequoia Larch Sapling Canopy Pinecone',
  ),
  chevron: pool(
    'Feathery Zigzag Migrating Skyward Arrowed Winging Tweed Rickrack Soaring Darting Flocking Wayfaring',
    'Arrow Flock Skein Gosling Goose Migration Weathervane Fletching Stripe Quiver Wingbeat Flyway',
  ),
  dashes: pool(
    'Stitched Chambray Hemmed Tailored Morse Sewn Velveteen Ribboned Seamed Threaded Denim Telegraph',
    'Stitch Seam Hem Thread Pinstripe Telegram Sampler Bobbin Pincushion Footpath Selvage Spool',
  ),
  spirals: pool(
    'Curling Coiled Swirling Twirling Whirling Winding Spun Curled Looping Scrolled Eddying Pirouetting',
    'Curl Coil Swirl Eddy Fiddlehead Nautilus Scroll Ringlet Pirouette Whorl Snail Pinwheel',
  ),
  ripples: pool(
    'Rippling Lapping Wading Skipping Lakeside Reedy Shoreward Swaying Glassy Riverside Paddling Skimming',
    'Lagoon Jetty Shallows Skipstone Lilypad Reed Rowboat Canoe Wavelet Mere Estuary Ford',
  ),
  beads: pool(
    'Pearled Opulent Opaline Garlanded Burnished Sequined Lustrous Baubled Gleaming Nacreous Trinket Heirloom',
    'Bangle Dewdrop Pearl Garnet Strand Abacus Bauble Bracelet Charm Opal Rosehip Currant',
  ),
  scallops: pool(
    'Seashell Lacy Frilled Ruffled Fluted Crimped Petticoat Seaside Tidewater Piecrust Eyelet Fringed',
    'Cove Shell Sandbar Doily Ruffle Frill Valance Parasol Seahorse Conch Tidepool Flounce',
  ),
  echo: pool(
    'Resounding Answering Canyon Ringing Chiming Calling Faint Returning Haloed Ringed Recalled Mirrored',
    'Refrain Chorus Reply Answer Yodel Cavern Grotto Encore Chime Shadow Reflection Canon',
  ),
  graded: pool(
    'Gossamer Drifted Scattered Sifted Dusted Powdered Sugared Misted Ombre Tapering Gauzy Flurried',
    'Sieve Dusting Moondust Stardust Mist Haze Sprinkle Sugar Sifter Dusk Scatter Hourglass',
  ),
  scissors: pool(
    'Handmade Wayward Freehand Playful Homespun Whittled Doodled Sketched Rambling Meandering Impromptu Carefree',
    'Sketch Whittle Doodle Fancy Scribble Ramble Meander Whim Notion Daydream Jotting Caprice',
  ),
  few: pool(
    'Restful Hushed Tidy Calm Weightless Modest Unadorned Pristine Dulcet Humble Small Unspoken',
    'Haiku Pebble Hush Pause Moment Crumb Mote Wisp Inkling Glimpse Glint Sip',
  ),
  many: pool(
    'Intricate Woven Ornate Lavish Elaborate Filigreed Gothic Baroque Brocade Storied Abundant Bustling',
    'Filigree Cathedral Tapestry Labyrinth Arabesque Symphony Opus Menagerie Kaleidoscope Tracery Cornucopia Fretwork',
  ),
  four: pool(
    'Cardinal Crossroads Windowed Courtly Mullioned Squared Northerly Easterly Westerly Southerly Paned Charted',
    'Windowpane Casement Crossing Quadrille Courtyard Cloister Quilt Tile Windmill Signpost Map Shutter',
  ),
  five: pool(
    'Petaled Blossoming Primrose Flowering Blooming Pentatonic Springtime Periwinkle Briar Maytime Quince Maypole',
    'Blossom Starfish Larkspur Hawthorn Geranium Jasmine Quintet Bellflower Cinquefoil Starflower Buttercup Campion',
  ),
  eight: pool(
    'Clockwork Wheeling Turning Spoked Octave Carousel Revolving Whirring Spinning Geared Pendulum Waterwheel',
    'Wheel Spoke Turnstile Cog Windrose Octet Mill Spindle Whirligig Helm Capstan Roundabout',
  ),
  twelve: pool(
    'Hourly Yearlong Noontide Calendar Sundial Clocktower Radiant Minster Abbey Belfry Perennial Jubilee',
    'Dial Hour Almanac Rosette Mandala Year Noon Oriel Carillon Daisy Aster Dahlia',
  ),
  round: pool(
    'Moonlike Buoyant Full Circling Curved Domed Pillowy Cushioned Smooth Brimful Rolling Tumbled',
    'Pond Saucer Globe Dome Platter Coin Medallion Hoop Tambourine Biscuit Scone Cameo',
  ),
  pointed: pool(
    'Alpine Peaked Spired Steepled Tapered Lofty Summit Mountain Highland Turreted Craggy Icicled',
    'Spire Steeple Peak Pinnacle Turret Castle Parapet Obelisk Crest Finial Tor Ridge',
  ),
  pinked: pool(
    'Nibbled Notched Crisp Pleated Crinkled Calico Gingham Plaid Paisley Patchwork Serrated Folded',
    'Swatch Shears Nibble Pleat Concertina Ticket Crinkle Remnant Bolt Chiffon Postmark Crocodile',
  ),
  fringed: pool(
    'Tasseled Billowing Trailing Waltzing Flapper Jazzy Grassy Wispy Shawled Breezy Tousled Swaying',
    'Carpet Lampshade Curtain Poncho Foxtrot Eyelash Fandango Tango Ryegrass Surrey Hammock Pampas',
  ),
  picots: pool(
    'Knotted Tatted Looped Crocheted Dapper Bobbled Beribboned Trimmed Tufted Primped Frothy Bowed',
    'Crochet Knot Loop Bobble Trimming Handkerchief Tuft Bonnet Collar Bolero Tatting Corsage',
  ),
  eyelets: pool(
    'Cobbled Buckled Openwork Lilting Daylit Slippered Latched Tiptoe Tuneful Whistling Piccolo Ballroom',
    'Bootlace Keyhole Ocarina Buckle Slipper Grommet Buttonhole Harmonica Flute Pianola Colander Whistle',
  ),
  stitches: pool(
    'Knitted Purled Cabled Ribbed Mohair Thimbled Corduroy Heathered Merino Cashmere Angora Woolly',
    'Cardigan Pullover Purl Sock Cushion Beret Muffler Earmuff Shuttle Yoke Tweed Alpaca',
  ),
  ladder: pool(
    'Climbing Rising Ascending Upward Skyward Attic Treetop Leaping Stepped Scaling Reaching Trellised',
    'Rung Climb Stairway Treehouse Hayloft Beanstalk Lookout Landing Stile Skylark Rigging Ascent',
  ),
} as const satisfies Record<string, NamePool>;

export type NamePoolKey = keyof typeof NAME_POOLS;

/**
 * The pool each kind leans toward; `null` is a kind with no words. Close shapes share a pool. A
 * row of a stamp (`'stamp'`) leans toward the pool of the stamp it repeats.
 */
export const NAME_POOL_OF = {
  stamp: {
    circle: 'spots',
    diamond: 'diamond',
    triangle: 'triangle',
    hexagon: 'comb',
    star5: 'star',
    star6: 'star',
    heart: 'heart',
    drop: 'drop',
    moon: 'moon',
    leaf: 'leaf',
    tree: 'tree',
    chevron: 'chevron',
  },
  motif: {
    dots: 'spots',
    honeycomb: 'comb',
    dashes: 'dashes',
    chevrons: 'chevron',
    diamonds: 'diamond',
    stars: 'star',
    spirals: 'spirals',
    ripples: 'ripples',
  },
  style: {
    beads: 'beads',
    scallops: 'scallops',
    echo: 'echo',
    graded: 'graded',
    pinking: 'pinked',
    fringe: 'fringed',
    picots: 'picots',
    eyelets: 'eyelets',
    stitches: 'stitches',
    teardrops: 'drop',
    leaves: 'leaf',
    ladder: 'ladder',
    stamps: 'stamp',
    rings: 'beads',
    rays: null,
  },
  /** Every cut made by hand with the scissors. */
  scissors: 'scissors',
  /** Few cuts, and many. */
  few: 'few',
  many: 'many',
  order: { 3: null, 4: 'four', 5: 'five', 6: null, 8: 'eight', 12: 'twelve' },
  shape: { plain: null, round: 'round', pointed: 'pointed' },
} as const satisfies {
  stamp: Record<StampId, NamePoolKey | null>;
  motif: Record<Motif, NamePoolKey | null>;
  style: Record<DecorStyle, NamePoolKey | 'stamp' | null>;
  scissors: NamePoolKey;
  few: NamePoolKey;
  many: NamePoolKey;
  order: Record<SymmetryOrder, NamePoolKey | null>;
  shape: Record<StartingShape, NamePoolKey | null>;
};
