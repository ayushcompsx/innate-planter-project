/** @type {import('next').NextConfig} */
export default {
  serverExternalPackages: ['sharp'],
  outputFileTracingIncludes: { '/api/**/*': ['./assets/products/**/*', './data/**/*'] },
};
