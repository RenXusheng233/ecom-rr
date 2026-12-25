'use client'

import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './ui/form'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Checkbox } from './ui/checkbox'
import { ScrollArea } from './ui/scroll-area'
import type { CategoryType } from '@repo/types'
import {
  ProductWriteSchema,
  COLORS,
  SIZES,
  type ProductFormInput,
  type ProductWriteInput,
} from '@repo/types/product-form'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import {
  useAdminRequest,
  useCatalogWrite,
  useAdminQuery,
} from '@/hooks/use-admin-api'
import { uploadProductImage } from '@/lib/product-image-upload'

type ProductFormProps = {
  product?: { id: number; fields: ProductFormInput }
  onSaved?: () => void
  onSavingChange?: (saving: boolean) => void
}

export default function ProductForm({
  product,
  onSaved,
  onSavingChange,
}: ProductFormProps) {
  const formId = useId()
  const [uploadingColors, setUploadingColors] = useState<string[]>([])
  const [uploadedNames, setUploadedNames] = useState<Record<string, string>>({})
  const form = useForm<ProductWriteInput>({
    resolver: zodResolver(ProductWriteSchema),
    defaultValues: product?.fields ?? {
      name: '',
      shortDescription: '',
      description: '',
      price: 0,
      categorySlug: '',
      colors: [],
      sizes: [],
      images: {},
    },
  })

  const {
    control,
    formState: { dirtyFields, isDirty },
  } = form

  const {
    data: categoryData,
    isError: categoryError,
    refetch,
  } = useAdminQuery('/categories/admin')
  const request = useAdminRequest()
  const write = useCatalogWrite()
  const failureMessage = product
    ? 'Failed to update product'
    : 'Failed to add product'
  const mutation = useMutation({
    onMutate: () => onSavingChange?.(true),
    mutationFn: async (data: Partial<ProductWriteInput>) => {
      await write(product ? `/products/${product.id}` : '/products', {
        method: product ? 'PUT' : 'POST',
        body: data,
      })
    },
    onSuccess: () => {
      toast.success(
        product
          ? 'Product updated successfully!'
          : 'Product added successfully!',
      )
      onSaved?.()
    },
    onError: (error) => {
      toast.error(error.message || failureMessage)
    },
    onSettled: () => onSavingChange?.(false),
  })

  function submit(data: ProductWriteInput) {
    if (uploadingColors.length || mutation.isPending) return

    const selected = new Set<string>(data.colors)
    const images = Object.fromEntries(
      Object.entries(data.images).filter(([color]) => selected.has(color)),
    )
    if (!product) {
      mutation.mutate({ ...data, images })
      return
    }

    const fields = Object.keys(dirtyFields) as (keyof ProductWriteInput)[]
    if (fields.length) {
      const changes = Object.fromEntries(
        fields.map((field) => [field, data[field]]),
      )
      if (dirtyFields.colors || dirtyFields.images) changes.images = images
      mutation.mutate(changes)
    }
  }

  async function uploadImage(file: File, color: string) {
    if (uploadingColors.includes(color)) return
    setUploadingColors((pending) => [...pending, color])
    try {
      const receipt = await uploadProductImage(file, request)
      setUploadedNames((names) => ({ ...names, [color]: file.name }))
      form.setValue(
        'images',
        { ...form.getValues('images'), [color]: receipt },
        {
          shouldDirty: true,
          shouldValidate: true,
        },
      )
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to upload image',
      )
    } finally {
      setUploadingColors((pending) =>
        pending.filter((value) => value !== color),
      )
    }
  }

  const renderFormInputField = (
    name: 'name' | 'shortDescription' | 'description' | 'price',
    description: string,
  ) => (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{name.charAt(0).toUpperCase() + name.slice(1)}</FormLabel>
          <FormControl>
            {name === 'description' ? (
              <Textarea {...field} disabled={mutation.isPending} />
            ) : (
              <Input type="text" {...field} disabled={mutation.isPending} />
            )}
          </FormControl>
          <FormDescription>{description}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  )

  return (
    <SheetContent>
      <ScrollArea className="h-screen">
        <SheetHeader>
          <SheetTitle className="mb-4">
            {product ? 'Edit Product' : 'Add Product'}
          </SheetTitle>
          <SheetDescription asChild>
            <Form {...form}>
              <form className="space-y-8" onSubmit={form.handleSubmit(submit)}>
                {renderFormInputField('name', 'Enter the name of the product.')}
                {renderFormInputField(
                  'shortDescription',
                  'Enter the short description of the product.',
                )}
                {renderFormInputField(
                  'description',
                  'Enter the description of the product.',
                )}
                <FormField
                  control={control}
                  name="price"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Price</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          {...field}
                          disabled={mutation.isPending}
                          onChange={(e) =>
                            field.onChange(Number(e.target.value))
                          }
                        />
                      </FormControl>
                      <FormDescription>
                        Enter the price of the product in USD.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {categoryError && (
                  <div role="alert">
                    Unable to load categories.{' '}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void refetch()}
                    >
                      Try again
                    </Button>
                  </div>
                )}
                {categoryData && (
                  <FormField
                    control={control}
                    name="categorySlug"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <FormControl>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value}
                            disabled={mutation.isPending}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select a category" />
                            </SelectTrigger>
                            <SelectContent>
                              {categoryData?.map((cat: CategoryType) => (
                                <SelectItem key={cat.id} value={cat.slug}>
                                  {cat.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormDescription>
                          Select the category of the product.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={control}
                  name="sizes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sizes</FormLabel>
                      <FormControl>
                        <div className="grid grid-cols-3 gap-4 my-2">
                          {SIZES.map((size) => (
                            <div key={size} className="flex items-center gap-2">
                              <Checkbox
                                id={`${formId}-size-${size}`}
                                disabled={mutation.isPending}
                                checked={field.value?.includes(size)}
                                onCheckedChange={(check) => {
                                  const currValues = field.value || []
                                  field.onChange(
                                    check
                                      ? [...currValues, size]
                                      : currValues.filter(
                                          (val) => val !== size,
                                        ),
                                  )
                                }}
                              />
                              <label
                                htmlFor={`${formId}-size-${size}`}
                                className="text-xs"
                              >
                                {size}
                              </label>
                            </div>
                          ))}
                        </div>
                      </FormControl>
                      <FormDescription>
                        Select the available sizes for the product.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="colors"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Colors</FormLabel>
                      <FormControl>
                        <div className="space-y-4">
                          <div className="grid grid-cols-3 gap-4 my-2">
                            {COLORS.map((color) => (
                              <div
                                key={color}
                                className="flex items-center gap-2"
                              >
                                <Checkbox
                                  id={`${formId}-color-${color}`}
                                  disabled={
                                    mutation.isPending ||
                                    uploadingColors.includes(color)
                                  }
                                  checked={field.value?.includes(color)}
                                  onCheckedChange={(check) => {
                                    const currValues = field.value || []
                                    field.onChange(
                                      check
                                        ? [...currValues, color]
                                        : currValues.filter(
                                            (val) => val !== color,
                                          ),
                                    )
                                  }}
                                />
                                <label
                                  htmlFor={`${formId}-color-${color}`}
                                  className="text-xs flex items-center gap-2"
                                >
                                  <div
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: color }}
                                  />
                                  {color}
                                </label>
                              </div>
                            ))}
                          </div>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Select the available colors for the product.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="images"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Images</FormLabel>
                      <FormControl>
                        <div>
                          {form.watch('colors')?.map((color) => (
                            <div
                              key={color}
                              className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1"
                            >
                              <div className="flex items-center gap-2">
                                <div
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: color }}
                                />
                                <span className="text-sm font-medium min-w-[60px]">
                                  {color}:
                                </span>
                              </div>
                              <label className="cursor-pointer rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring has-disabled:cursor-not-allowed has-disabled:opacity-50">
                                <input
                                  className="sr-only"
                                  type="file"
                                  accept="image/*"
                                  aria-label={`Image for ${color}`}
                                  aria-describedby={`${formId}-upload-${color}`}
                                  disabled={
                                    mutation.isPending ||
                                    uploadingColors.includes(color)
                                  }
                                  onChange={(e) => {
                                    const file = e.target.files?.[0]
                                    // Allow another attempt with the same file.
                                    e.target.value = ''
                                    if (file) void uploadImage(file, color)
                                  }}
                                />
                                {field.value?.[color]
                                  ? 'Replace image'
                                  : 'Choose image'}
                              </label>
                              <div
                                id={`${formId}-upload-${color}`}
                                role="status"
                                className="col-start-2 text-sm [overflow-wrap:anywhere]"
                              >
                                {uploadingColors.includes(color) ? (
                                  'Uploading…'
                                ) : uploadedNames[color] ? (
                                  <>
                                    <span className="text-green-700 dark:text-green-400">
                                      Uploaded
                                    </span>
                                    {' · '}
                                    <bdi>{uploadedNames[color]}</bdi>
                                  </>
                                ) : field.value?.[color] ? (
                                  'Image ready'
                                ) : (
                                  <span className="text-destructive">
                                    Required
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type="submit"
                  disabled={
                    mutation.isPending ||
                    uploadingColors.length > 0 ||
                    (Boolean(product) && !isDirty)
                  }
                  className="disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {mutation.isPending
                    ? 'Saving...'
                    : product
                      ? 'Save changes'
                      : 'Submit'}
                </Button>
              </form>
            </Form>
          </SheetDescription>
        </SheetHeader>
      </ScrollArea>
    </SheetContent>
  )
}
